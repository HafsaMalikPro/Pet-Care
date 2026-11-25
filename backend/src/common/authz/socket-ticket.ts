/** Socket tickets: single-use, 60-second credentials for the Socket.IO handshake (only the hash is stored). */
export const SOCKET_TICKET_TTL_SECONDS = 60;
export const socketTicketKey = (ticketHash: string) => `wsticket:${ticketHash}`;
