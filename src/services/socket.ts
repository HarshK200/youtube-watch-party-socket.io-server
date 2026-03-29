import { Server } from "socket.io";
import { PartySession } from "../domain/PartySession.js";
import prisma from "../db.js";
import { PartySessionMember } from "../domain/PartySessionMember.js";

class SocketService {
  private _io: Server;
  private _watchParties: Map<string, PartySession>;
  // private _watchPartyCleanupTimers: Map<string, NodeJS.Timeout>;
  // private _watchPartyMemberCleanupTimers: Map<
  //   { watchpartyId: string; userId: string },
  //   NodeJS.Timeout
  // >;

  constructor() {
    this._io = new Server({
      cors: {
        origin: "http://localhost:3000",
        methods: ["GET", "POST"],
        credentials: true,
      },
    });

    this._watchParties = new Map<string, PartySession>();
    // this._watchPartyCleanupTimers = new Map<string, NodeJS.Timeout>();
    // this._watchPartyMemberCleanupTimers = new Map<
    //   { watchpartyId: string; userId: string },
    //   NodeJS.Timeout
    // >();
  }

  public bindEventHandlers() {
    // NOTE: No join_room event the connection is itself the join_room event
    this._io.on("connection", async (socket) => {
      const { userId, partyId } = socket.handshake.auth;
      if (!userId || !partyId) {
        socket.disconnect(true);
        return;
      }
      console.log(
        `User with id: ${userId}, wanting to join watchparty with id: ${partyId}`,
      );

      // validate watchparty
      const watchPartyDB = await prisma.watchParty.findUnique({
        where: {
          id: partyId,
        },
      });
      if (!watchPartyDB) {
        socket.emit("error", "Watchparty does not exist");
        socket.disconnect(true);
        return;
      }

      // validate if user is a member of watchparty
      const memberDB = await prisma.watchpartyMember.findFirst({
        where: {
          userId: userId,
          watchPartyId: partyId,
        },
      });
      if (!memberDB) {
        socket.emit("error", "User is not a member of the watchParty");
        socket.disconnect(true);
        return;
      }
      // TODO: this user might be reconnecting so now clear any _watchPartyMemberCleanupTimers for this userId in this watchpartyId

      // create or get watchParty instance
      if (!this._watchParties.get(partyId)) {
        this._watchParties.set(partyId, new PartySession(partyId));
      }
      const party = this._watchParties.get(partyId)!;
      // TODO: since we are adding a new member clear any _watchPartyCleanupTimers for this watchparty

      // add new watchPartyMember
      const member = new PartySessionMember(
        memberDB.userId,
        memberDB.role,
        socket.id,
      );
      party.addMember(member);

      // NOTE: Join socket room
      socket.join(partyId);

      // ======================================
      //            EVENT HANDLERS
      // ======================================

      socket.on("play", ({ time }) => {
        if (member.role === "VIEWER") return;

        party.broadcast(this._io, "play", { time }, socket);
      });

      socket.on("pause", ({ time }) => {
        if (member.role === "VIEWER") return;

        party.broadcast(this._io, "pause", { time }, socket);
      });

      // TODO: seek

      // ======================================
      //            DISCONNECT
      // ======================================

      socket.on("disconnect", async () => {
        console.log(`User ${userId} disconnected`);
        party.removeMember(userId);

        // HACK: post db cleanupTimer setTimout of 5 seconds with the userId after which delete WatchPartyMember entry from the db unless user joins back,
        // if user joins back then clearTimout * UPDATE CODE IN CONNECTION *
        // if member.role === "HOST" then also write reassin new Host logic

        // const memberDeleteTimer = setTimeout(async () => {
        //   try {
        //     const result = await prisma.watchpartyMember.delete({
        //       where: {
        //         watchPartyId_userId: {
        //           watchPartyId: partyId,
        //           userId: userId,
        //         },
        //       },
        //     });
        //
        //     if (!result)
        //       throw new Error(
        //         `Error deleting watchPartyMember with userId: ${member.userId} and watchPartyId: ${partyId}`,
        //       );
        //
        //     // NOTE: handle if user role was host
        //
        //     if (member.role === "HOST") {
        //       this._io.to(partyId).emit("host_left");
        //
        //       // NOTE: assign new host
        //
        //       const newHostId = await party.assignNewHost();
        //       if (newHostId) {
        //         try {
        //           const result = await prisma.watchpartyMember.update({
        //             where: {
        //               watchPartyId_userId: {
        //                 watchPartyId: partyId,
        //                 userId: newHostId,
        //               },
        //             },
        //             data: {
        //               role: "HOST",
        //             },
        //           });
        //           if (!result)
        //             throw new Error(
        //               `Error updating Role of watchPartyMember with userId: ${member.userId} and watchPartyId: ${partyId}`,
        //             );
        //         } catch (e) {
        //           console.log(e);
        //         }
        //       }
        //     }
        //   } catch (e) {
        //     console.log(e);
        //   }
        // }, 5000);
        //   this._watchPartyMemberCleanupTimers.set(
        //     member.userId,
        //     memberDeleteTimer,
        //   );

        // HACK: check if watchParty has no member left
        // if no members left then add a timeout for party cleanup i.e.
        // delete the watchparty from the db if no-one joins in 10 seconds

        // if (party.size() === 0) {
        //   const partyDeleteTimer = setTimeout(async () => {
        //     try {
        //       const result = await prisma.watchParty.delete({
        //         where: {
        //           id: party.watchPartyId,
        //         },
        //       });
        //     } catch (e) {
        //       console.log("Error");
        //     }
        //   }, 10000);
        //
        //   this._watchPartyCleanupTimers.set(
        //     party.watchPartyId,
        //     partyDeleteTimer,
        //   );
        // }
      });
    });
  }

  get io() {
    return this._io;
  }
}

export default SocketService;
