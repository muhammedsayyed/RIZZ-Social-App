import type { Server as HttpServer } from "node:http";
import mongoose from "mongoose";
import { Server, Socket } from "socket.io";
import tokenServiceInstance from "../common/security/token.security";
import { IMessage } from "../common/interface";
import { UserRepository } from "../common/repository";
import { ALLOWED_ORIGINS } from "../config";
import chatService from "../modules/chat/chat.service";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;
const onlineSockets = new Map<string, Set<string>>();
const userRepository = new UserRepository();

let socketServer: Server | null = null;

export const userRoom = (userId: string | mongoose.Types.ObjectId): string => {
    return `user:${userId.toString()}`;
};

export const serializeMessage = (message: any) => {
    const plain = typeof message?.toObject === "function" ? message.toObject() : message ?? {};
    const id = plain._id ? plain._id.toString() : plain.id;
    return {
        id,
        _id: id,
        senderId: plain.senderId?.toString(),
        receiverId: plain.receiverId?.toString(),
        content: plain.content,
        createdAt: plain.createdAt ?? null,
        updatedAt: plain.updatedAt ?? null,
    };
};

const addOnlineSocket = (userId: string, socketId: string): boolean => {
    let sockets = onlineSockets.get(userId);
    if (!sockets) {
        sockets = new Set<string>();
        onlineSockets.set(userId, sockets);
    }
    const wasOffline = sockets.size === 0;
    sockets.add(socketId);
    return wasOffline;
};

const removeOnlineSocket = (userId: string, socketId: string): boolean => {
    const sockets = onlineSockets.get(userId);
    if (!sockets) return false;
    sockets.delete(socketId);
    if (sockets.size > 0) return false;
    onlineSockets.delete(userId);
    return true;
};

const extractToken = (socket: Socket): string | null => {
    const token = socket.handshake.auth?.token;
    if (typeof token !== "string" || !token.trim()) return null;
    return token.startsWith("Bearer ") ? token.slice("Bearer ".length).trim() : token.trim();
};

const handleSendMessage = async (
    socket: Socket,
    payload: any,
    acknowledgement?: (response: { status: string; message?: any; error?: string }) => void
) => {
    try {
        const userId = socket.data.userId as string;
        const receiverId = payload?.receiverId ?? payload?.to;
        const content = payload?.content ?? payload?.message;

        const message = await chatService.sendMessage(userId, receiverId, content);
        const serialized = serializeMessage(message);

        // Private delivery only: never io.emit for direct messages.
        socketServer?.to(userRoom(receiverId.toString())).emit("new_message", serialized);
        if (typeof acknowledgement === "function") {
            acknowledgement({ status: "ok", message: serialized });
        }
    } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to send message";
        socket.emit("message_error", { message });
        if (typeof acknowledgement === "function") {
            acknowledgement({ status: "error", error: message });
        }
    }
};

const handleTyping = async (socket: Socket, payload: any) => {
    try {
        const userId = socket.data.userId as string;
        const receiverId = payload?.receiverId ?? payload?.to;
        if (typeof receiverId !== "string" || !OBJECT_ID_PATTERN.test(receiverId)) return;
        if (receiverId === userId) return;

        const receiver = await userRepository.findById({
            id: new mongoose.Types.ObjectId(receiverId),
            projection: { _id: 1 },
            options: { lean: true },
        });
        if (!receiver) return;

        // Typing notifications are private too: only the target user's room receives them.
        socketServer?.to(userRoom(receiverId)).emit("user_typing", {
            senderId: userId,
            receiverId,
            isTyping: payload?.isTyping !== false,
            timestamp: new Date().toISOString(),
        });
    } catch {
        // Ignore invalid typing lookup errors without crashing the socket connection.
    }
};

export const initSocket = (httpServer: HttpServer): Server => {
    const io = new Server(httpServer, {
        cors: {
            origin: (origin, callback) => {
                if (!origin) return callback(null, true);
                if (ALLOWED_ORIGINS.includes(origin)) return callback(null, true);
                return callback(new Error("Origin not allowed by CORS"), false);
            },
        },
    });

    io.use(async (socket, next) => {
        try {
            const token = extractToken(socket);
            if (!token) return next(new Error("Unauthorized"));

            const { user } = await tokenServiceInstance.decodeToken({
                authorization: token,
            });
            socket.data.userId = user._id.toString();
            socket.data.user = user;
            next();
        } catch (error) {
            next(new Error("Unauthorized"));
        }
    });

    io.on("connection", (socket) => {
        const userId = socket.data.userId as string;
        socket.join(userRoom(userId));

        if (addOnlineSocket(userId, socket.id)) {
            io.emit("user_online", {
                userId,
                online: true,
                timestamp: new Date().toISOString(),
            });
        }

        socket.on("send_message", (payload: any, acknowledgement?: any) => {
            void handleSendMessage(socket, payload, acknowledgement);
        });

        socket.on("typing", (payload: any) => {
            void handleTyping(socket, payload);
        });

        socket.on("disconnect", () => {
            if (removeOnlineSocket(userId, socket.id)) {
                io.emit("user_offline", {
                    userId,
                    online: false,
                    timestamp: new Date().toISOString(),
                });
            }
        });
    });

    socketServer = io;
    return io;
};

export const getSocketServer = (): Server | null => socketServer;

export const emitNewMessage = async (message: IMessage | any): Promise<void> => {
    if (!socketServer) return;
    const receiverId = message?.receiverId?.toString?.() ?? message?.toObject?.().receiverId?.toString?.();
    if (!receiverId) return;
    socketServer.to(userRoom(receiverId)).emit("new_message", serializeMessage(message));
};
