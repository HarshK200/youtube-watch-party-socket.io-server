import type { Role } from "../generated/prisma/enums.js";

export class PartySessionMember {
  public userId: string;
  public role: Role;
  public socketId: string;
  public firstname: string;
  public lastname: string;

  constructor(
    userId: string,
    role: Role,
    socketId: string,
    firstname: string,
    lastname: string,
  ) {
    this.userId = userId;
    this.role = role;
    this.socketId = socketId;
    this.firstname = firstname;
    this.lastname = lastname;
  }
}
