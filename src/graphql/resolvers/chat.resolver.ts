import mongoose from "mongoose";
import { UserRepository } from "../../common/repository";
import { NotfoundException } from "../../common/exception";
import chatService from "../../modules/chat/chat.service";
import { emitNewMessage } from "../../socket";
import { GraphQLContext, requireAuth } from "../context";
import {
    PRIVATE_USER_PROJECTION,
    assertNonEmptyString,
    assertObjectId,
    normalizePagination,
} from "../helpers";

const userRepository = new UserRepository();

interface MessageHistoryArgs {
    userId: string;
    page?: number;
    limit?: number;
}

interface SendMessageArgs {
    receiverId: string;
    content: string;
}

export const chatResolvers = {
    Query: {
        messageHistory: async (
            _parent: unknown,
            args: MessageHistoryArgs,
            context: GraphQLContext
        ) => {
            const currentUser = requireAuth(context);
            const otherUserId = assertObjectId(args.userId, "userId");
            const { page, limit } = normalizePagination(args.page, args.limit, {
                defaultLimit: 20,
                maxLimit: 100,
            });
            return await chatService.getMessageHistory(currentUser, otherUserId, page, limit);
        },
    },

    Mutation: {
        sendMessage: async (_parent: unknown, args: SendMessageArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const receiverId = assertObjectId(args.receiverId, "receiverId");
            const content = assertNonEmptyString(args.content, "content", { max: 5000 });
            const message = await chatService.sendMessage(currentUser, receiverId, content);
            // GraphQL sends use the same private receiver room as Socket.io sends.
            await emitNewMessage(message);
            return message;
        },
    },

    Message: {
        id: (parent: any) => parent._id?.toString() ?? parent.id?.toString(),
        senderId: (parent: any) => parent.senderId?.toString(),
        receiverId: (parent: any) => parent.receiverId?.toString(),
        sender: async (parent: any) => {
            const sender = await userRepository.findById({
                id: new mongoose.Types.ObjectId(parent.senderId),
                projection: PRIVATE_USER_PROJECTION,
                options: { lean: true },
            });
            if (!sender) throw new NotfoundException("Message sender not found");
            return sender;
        },
        receiver: async (parent: any) => {
            const receiver = await userRepository.findById({
                id: new mongoose.Types.ObjectId(parent.receiverId),
                projection: PRIVATE_USER_PROJECTION,
                options: { lean: true },
            });
            if (!receiver) throw new NotfoundException("Message receiver not found");
            return receiver;
        },
    },
};
