export type SocketResponse<T = any> = {
  ok: boolean;
  status?: number;
  message?: string;
  data?: T;
};
