import mongoose, { HydratedDocument } from "mongoose";
import { ForbiddenException, NotfoundException } from "../../common/exception";
import { IUser } from "../../common/interface";
import { NotificationRepository } from "../../common/repository";

export class NotificationService {
    private notificationRepository: NotificationRepository;

    constructor() {
        this.notificationRepository = new NotificationRepository();
    }

    // Fetch active notifications and count unseen notifications (is_seen = false)
    async getUserNotifications(user: HydratedDocument<IUser>) {
        const notifications = await this.notificationRepository.find({
            filter: { recipient_id: user._id, deleted_at: null },
            options: { sort: { created_at: -1 } },
        });

        const unseenCount = await this.notificationRepository.countDocuments({
            filter: {
                recipient_id: user._id,
                is_seen: false,
                deleted_at: null,
            },
        });

        return {
            notifications,
            unseenCount,
            count: unseenCount,
        };
    }

    // Mark single notification as seen when clicked (is_seen = true)
    async markAsSeen(user: HydratedDocument<IUser>, notificationId: string) {
        const notification = await this.notificationRepository.findById({
            id: new mongoose.Types.ObjectId(notificationId),
            options: { lean: false },
        });

        if (!notification || notification.deleted_at) {
            throw new NotfoundException("Notification not found");
        }

        if (notification.recipient_id.toString() !== user._id.toString()) {
            throw new ForbiddenException("You are not authorized to update this notification");
        }

        const updated = await this.notificationRepository.findByIdAndUpdate({
            id: notification._id,
            update: { $set: { is_seen: true } },
        });

        return updated;
    }

    // Mark all active notifications as seen at once (is_seen = true)
    async markAllAsSeen(user: HydratedDocument<IUser>) {
        await this.notificationRepository.updateMany({
            filter: { recipient_id: user._id, is_seen: false, deleted_at: null },
            update: { $set: { is_seen: true } },
        });

        return { message: "All notifications marked as seen" };
    }

    // Allow notification owner to manually soft delete notification
    async deleteNotification(user: HydratedDocument<IUser>, notificationId: string) {
        const notification = await this.notificationRepository.findById({
            id: new mongoose.Types.ObjectId(notificationId),
            options: { lean: false },
        });

        if (!notification || notification.deleted_at) {
            throw new NotfoundException("Notification not found");
        }

        if (notification.recipient_id.toString() !== user._id.toString()) {
            throw new ForbiddenException("You are not authorized to delete this notification");
        }

        await this.notificationRepository.findByIdAndUpdate({
            id: notification._id,
            update: { $set: { deleted_at: new Date() } },
        });

        return { message: "Notification deleted successfully" };
    }
}

export default new NotificationService();
