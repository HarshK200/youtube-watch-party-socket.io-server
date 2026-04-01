import { Server } from "socket.io";
import { PartySession } from "../domain/PartySession.js";
import prisma from "../db.js";
import { PartySessionMember } from "../domain/PartySessionMember.js";
import type { SocketResponse } from "../types.js";

class SocketService {
  private _io: Server;
  private _watchParties: Map<string, PartySession>;
  private _watchPartyCleanupTimers: Map<string, NodeJS.Timeout>;
  private _watchPartyMemberCleanupTimers: Map<
    { watchpartyId: string; userId: string },
    NodeJS.Timeout
  >;

  constructor() {
    this._io = new Server({
      cors: {
        origin: "http://localhost:3000",
        methods: ["GET", "POST"],
        credentials: true,
      },
    });

    this._watchParties = new Map<string, PartySession>();
    this._watchPartyCleanupTimers = new Map<string, NodeJS.Timeout>();
    this._watchPartyMemberCleanupTimers = new Map<
      { watchpartyId: string; userId: string },
      NodeJS.Timeout
    >();
  }

  public bindEventHandlers() {
    // connection is itself the join_room event
    this._io.on("connection", async (socket) => {
      const { userId, partyId } = socket.handshake.auth;
      if (!userId || !partyId) {
        socket.disconnect(true);
        return;
      }

      console.log(`User: ${userId} connected to party: ${partyId}`);

      // validate user
      const userDB = await prisma.user.findUnique({ where: { id: userId } });
      if (!userDB) {
        socket.emit("connection_error", {
          status: 403,
          message: "Invalid user",
        });
        socket.disconnect(true);
        return;
      }

      // validate watchparty
      const watchPartyDB = await prisma.watchParty.findUnique({
        where: {
          id: partyId,
        },
      });
      if (!watchPartyDB) {
        socket.emit("connection_error", {
          status: 404,
          message: "Watchparty does not exist",
        });
        socket.disconnect(true);
        return;
      }

      // validate if user is a member of watchparty
      const memberDB = await prisma.watchpartyMember.findUnique({
        where: {
          watchPartyId_userId: {
            userId: userId,
            watchPartyId: partyId,
          },
        },
      });
      if (!memberDB) {
        socket.emit("connection_error", {
          status: 403,
          message: "User is not a member of the watchParty",
        });
        socket.disconnect(true);
        return;
      }
      // NOTE: this user might be reconnecting so now clear any _watchPartyMemberCleanupTimers for this userId in this watchpartyId
      this._watchPartyMemberCleanupTimers.delete({
        watchpartyId: partyId,
        userId: userId,
      });

      // create or get watchParty instance
      if (!this._watchParties.get(partyId)) {
        this._watchParties.set(
          partyId,
          new PartySession(partyId, watchPartyDB.youtubeLink),
        );
      }
      const party = this._watchParties.get(partyId)!;
      // NOTE: adding a new member. therefore clear watchPartyCleanupTimers as partySize > 0
      this._watchPartyCleanupTimers.delete(partyId);

      // add new watchPartyMember
      const member = new PartySessionMember(
        memberDB.userId,
        memberDB.role,
        socket.id,
        userDB.firstname,
        userDB.lastname,
      );
      party.addMember(member);

      // NOTE: Join socket room and send socket inital party state only to this socket
      socket.join(partyId);
      socket.emit("party_state", {
        videoLink: party.videoLink,
        members: Array.from(party.getMembers()),
        hostId: party.getHostId(),
      });

      // ======================================
      //            EVENT HANDLERS
      // ======================================

      socket.on("play", ({ time }, callback: (res: SocketResponse) => void) => {
        if (member.role === "VIEWER")
          return callback({
            ok: false,
            status: 403,
            message: "Only host play the video",
          });

        console.log(
          `Broadcasting "play" at time: ${time} event for party: ${partyId}`,
        );
        party.broadcast(this._io, "play", { time }, socket);

        callback({
          ok: true,
        });
      });

      socket.on(
        "pause",
        ({ time }, callback: (res: SocketResponse) => void) => {
          if (member.role === "VIEWER")
            return callback({
              ok: false,
              status: 403,
              message: "Only host pause the video",
            });

          console.log(
            `Broadcasting "pause" at time: ${time} event for party: ${partyId}`,
          );
          party.broadcast(this._io, "pause", { time }, socket);

          callback({
            ok: true,
          });
        },
      );

      // socket.on("seek", ({ time }, callback: (res: SocketResponse) => void) => {
      //   if (member.role === "VIEWER")
      //     return callback({
      //       ok: false,
      //       status: 403,
      //       message: "Only host seek the video",
      //     });
      //
      //   console.log(
      //     `Broadcasting "seek" at time: ${time} event for party: ${partyId}`,
      //   );
      //   party.broadcast(this._io, "seek", { time }, socket);
      //
      //   callback({
      //     ok: true,
      //   });
      // });

      socket.on(
        "change_video",
        async ({ videoLink }, callback: (res: SocketResponse) => void) => {
          if (member.role === "VIEWER") {
            // return an error here Unauthorized access
            return callback({
              ok: false,
              status: 403,
              message: "Only host can change video",
            });
          }

          try {
            console.log(
              `Host with id ${member.userId} is trying to update party videoLink to videoLink`,
            );
            // NOTE: update videoLink in state
            party.videoLink = videoLink;

            // NOTE: updated videoLink in db
            await prisma.watchParty.update({
              where: {
                id: party.watchPartyId,
              },
              data: {
                youtubeLink: videoLink,
              },
            });

            // NOTE: broadcast to all party members
            party.broadcast(this._io, "change_video", { videoLink }, socket);
            console.log("Updated videoLink successfully");

            // return status ok
            callback({ ok: true });
          } catch (e) {
            console.error(e);
          }
        },
      );

      // ======================================
      //            DISCONNECT
      // ======================================

      //   socket.on("disconnect", async () => {
      //     console.log(`User ${userId} disconnected`);
      //     party.removeMember(userId);
      //
      //     // NOTE: post db cleanupTimer setTimout of 5 seconds with the userId after which delete WatchPartyMember entry from the db unless user joins back,
      //     // if user joins back then clearTimout * UPDATE CODE IN CONNECTION *
      //     // if member.role === "HOST" then also write reassin new Host logic
      //
      //     const memberDeleteTimer = setTimeout(async () => {
      //       try {
      //         const result = await prisma.watchpartyMember.delete({
      //           where: {
      //             watchPartyId_userId: {
      //               watchPartyId: partyId,
      //               userId: userId,
      //             },
      //           },
      //         });
      //
      //         if (!result)
      //           throw new Error(
      //             `Error deleting watchPartyMember with userId: ${member.userId} and watchPartyId: ${partyId}`,
      //           );
      //
      //         // NOTE: handle if user role was host
      //
      //         if (member.role === "HOST") {
      //           // redundant not needed for MVP
      //           // this._io.to(partyId).emit("host_left");
      //
      //           // NOTE: assign new host
      //           const newHostId = await party.assignNewHost();
      //           if (newHostId) {
      //             try {
      //               const result = await prisma.watchpartyMember.update({
      //                 where: {
      //                   watchPartyId_userId: {
      //                     watchPartyId: partyId,
      //                     userId: newHostId,
      //                   },
      //                 },
      //                 data: {
      //                   role: "HOST",
      //                 },
      //               });
      //               if (!result)
      //                 throw new Error(
      //                   `Error updating Role of watchPartyMember with userId: ${member.userId} and watchPartyId: ${partyId}`,
      //                 );
      //             } catch (e) {
      //               console.log(e);
      //             }
      //           }
      //         }
      //       } catch (e) {
      //         console.log(e);
      //       }
      //     }, 5000);
      //     this._watchPartyMemberCleanupTimers.set(
      //       { watchpartyId: party.watchPartyId, userId: member.userId },
      //       memberDeleteTimer,
      //     );
      //
      //     // NOTE: check if watchParty has no member left
      //     // if no members left then add a timeout for party cleanup i.e.
      //     // delete the watchparty from the db if no-one joins in 10 seconds
      //
      //     if (party.size() === 0) {
      //       const partyDeleteTimer = setTimeout(async () => {
      //         try {
      //           const result = await prisma.watchParty.delete({
      //             where: {
      //               id: party.watchPartyId,
      //             },
      //           });
      //           if (!result)
      //             throw new Error(
      //               `Error deleting WatchParty with id: ${partyId}`,
      //             );
      //         } catch (e) {
      //           console.log(e);
      //         }
      //       }, 10000);
      //
      //       this._watchPartyCleanupTimers.set(
      //         party.watchPartyId,
      //         partyDeleteTimer,
      //       );
      //     }
      //   });
    });
  }

  get io() {
    return this._io;
  }
}

export default SocketService;
