import WebSocket from 'ws';
import crypto from 'crypto';

export type RoomState = 'waiting' | 'pending' | 'active' | 'closed';

export interface GuestChannel {
  printMessage(from: string, content: string, ts: number): void;
  close(reason: string): void;
}

export interface Room {
  code: string;
  state: RoomState;
  hostWs: WebSocket;
  hostUsername: string;
  guest?: GuestChannel;
  guestUsername?: string;
  onGuestDecision?: (accepted: boolean) => void;
}

const rooms = new Map<string, Room>();
const wsToCode = new Map<WebSocket, string>();

export function createRoom(hostWs: WebSocket, hostUsername: string): Room {
  const code = crypto.randomBytes(3).toString('hex').toUpperCase();
  const room: Room = { code, state: 'waiting', hostWs, hostUsername };
  rooms.set(code, room);
  wsToCode.set(hostWs, code);
  return room;
}

export function getRoom(code: string): Room | undefined {
  return rooms.get(code.toUpperCase());
}

export function getRoomByWs(ws: WebSocket): Room | undefined {
  const code = wsToCode.get(ws);
  return code ? rooms.get(code) : undefined;
}

export function closeRoom(code: string): void {
  const room = rooms.get(code.toUpperCase());
  if (room) {
    wsToCode.delete(room.hostWs);
    rooms.delete(code.toUpperCase());
    room.state = 'closed';
  }
}
