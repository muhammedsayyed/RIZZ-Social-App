import mongoose from "mongoose";
import { UserRepository } from "../../common/repository";
import notificationService from "../../modules/notification/notification.service";
import { GraphQLContext, requireAuth } from "../context";
import { PRIVATE_USER_PROJECTION, assertObjectId } from "../helpers";

const userRepository = new UserRepository();

interface NotificationArgs {
    notificationId: string;
}

export const notificationResolvers = {
    Query: {
        notifications: async (_parent: unknown, _args: unknown, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            return await notificationService.getUserNotifications(currentUser);
        },
    },

    Mutation: {
        markNotificationSeen: async (
            _parent: unknown,
            args: NotificationArgs,
            context: GraphQLContext
        ) => {
            const currentUser = requireAuth(context);
            const notificationId = assertObjectId(args.notificationId, "notificationId");
            return await notificationService.markAsSeen(currentUser, notificationId);
        },

        markAllNotificationsSeen: async (
            _parent: unknown,
            _args: unknown,
            context: GraphQLContext
        ) => {
            const currentUser = requireAuth(context);
            return await notificationService.markAllAsSeen(currentUser);
        },

        deleteNotification: async (
            _parent: unknown,
            args: NotificationArgs,
            context: GraphQLContext
        ) => {
            const currentUser = requireAuth(context);
            const notificationId = assertObjectId(args.notificationId, "notificationId");
            return await notificationService.deleteNotification(currentUser, notificationId);
        },
    },

    Notification: {
        id: (parent: any) => parent._id?.toString() ?? parent.id?.toString(),
        recipientId: (parent: any) => parent.recipient_id?.toString(),
        senderId: (parent: any) => parent.sender_id?.toString(),
        targetId: (parent: any) => parent.target_id ? parent.target_id.toString() : null,
        isSeen: (parent: any) => parent.is_seen ?? false,
        createdAt: (parent: any) => parent.created_at ?? parent.createdAt ?? null,
        sender: async (parent: any) => {
            return await userRepository.findById({
                id: new mongoose.Types.ObjectId(parent.sender_id),
                projection: PRIVATE_USER_PROJECTION,
                options: { lean: true },
            });
        },
        recipient: async (parent: any) => {
            return await userRepository.findById({
                id: new mongoose.Types.ObjectId(parent.recipient_id),
                projection: PRIVATE_USER_PROJECTION,
                options: { lean: true },
            });
        },
    },
};
