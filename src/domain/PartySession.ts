import type { Server, Socket } from "socket.io";
import type { PartySessionMember } from "./PartySessionMember.js";

export class PartySession {
  public videoLink: string;
  public watchPartyId: string;
  public lastStateChangeTime: number; // in seconds
  public isPlaying: boolean;

  private members: Map<string, PartySessionMember>;
  private hostId: string | null;

  constructor(partyId: string, videoLink: string) {
    this.watchPartyId = partyId;
    this.videoLink = videoLink;
    this.members = new Map<string, PartySessionMember>();
    this.hostId = null;
    this.lastStateChangeTime = 0;
    this.isPlaying = false;
  }

  // ================================================
  //                    METHODS
  // ================================================

  addMember(member: PartySessionMember) {
    this.members.set(member.userId, member);

    if (member.role === "HOST") this.hostId = member.userId;
  }

  removeMember(userId: string) {
    const member = this.members.get(userId);
    if (!member) return;

    this.members.delete(userId);

    if (member.role === "HOST") this.hostId = null;
  }

  broadcast(io: Server, event: string, data: any, excludeSocket?: Socket) {
    if (excludeSocket) {
      excludeSocket.to(this.watchPartyId).emit(event, data);
    } else {
      io.to(this.watchPartyId).emit(event, data);
    }
  }

  // NOTE: assigns the first member in members Map as HOST and returns its userId. If no members left in party to assign returns null
  async assignNewHost() {
    for (const member of this.members.values()) {
      this.hostId = member.userId;
      return member.userId;
    }

    console.log("No member left in party to assign as host");
    this.hostId = null;
    return null;
  }

  hasHost() {
    return this.hostId !== null;
  }

  isHost(userId: string) {
    return userId === this.hostId;
  }

  size() {
    return this.members.size;
  }

  getMembers() {
    return this.members.values();
  }

  getHostId() {
    return this.hostId;
  }

  get currentTime() {
    const currentTime = new Date().getTime();

    return 0;
  }
}
