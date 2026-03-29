import type { Role } from "../generated/prisma/enums.js";

export class PartySessionMember {
  public userId: string;
  public role: Role;
  public socketId: string;

  constructor(userId: string, role: Role, socketId: string) {
    this.userId = userId;
    this.role = role;
    this.socketId = socketId;
  }
}
