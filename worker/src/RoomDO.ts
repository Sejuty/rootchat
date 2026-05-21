export interface RoomData {
  code: string;
  tunnelHost: string;
  hostUsername: string;
  createdAt: number;
}

export class RoomDO {
  private state: DurableObjectState;
  private room: RoomData | null = null;

  constructor(state: DurableObjectState) {
    this.state = state;
  }

  async fetch(request: Request): Promise<Response> {
    switch (request.method) {
      case 'PUT': {
        this.room = await request.json() as RoomData;
        await this.state.storage.put('room', this.room);
        await this.state.storage.setAlarm(Date.now() + 4 * 60 * 60 * 1_000);
        return new Response('ok');
      }
      case 'GET': {
        if (!this.room) this.room = (await this.state.storage.get<RoomData>('room')) ?? null;
        if (!this.room) return new Response(null, { status: 404 });
        return Response.json(this.room);
      }
      case 'DELETE': {
        this.room = null;
        await this.state.storage.deleteAll();
        return new Response('ok');
      }
      default:
        return new Response('Method Not Allowed', { status: 405 });
    }
  }

  async alarm(): Promise<void> {
    this.room = null;
    await this.state.storage.deleteAll();
  }
}
