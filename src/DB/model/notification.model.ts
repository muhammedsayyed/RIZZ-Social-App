import mongoose, { HydratedDocument } from "mongoose";
import { INotification } from "../../common/interface";

const notificationSchema = new mongoose.Schema<INotification>(
    {
        recipient_id: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        sender_id: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
        },
        type: {
            type: String,
            required: true,
        },
        target_id: {
            type: mongoose.Schema.Types.ObjectId,
            required: false,
        },
        is_seen: {
            type: Boolean,
            default: false,
        },
        created_at: {
            type: Date,
            default: Date.now,
        },
    },
    {
        strict: true,
        strictQuery: true,
        toJSON: { virtuals: true },
        toObject: { virtuals: true },
    }
);

notificationSchema.virtual("notification_id").get(function () {
    return this._id;
});

export const NotificationModel: mongoose.Model<INotification> =
    (mongoose.models.Notification as mongoose.Model<INotification>) ||
    mongoose.model<INotification>("Notification", notificationSchema);

export type HNotification = HydratedDocument<INotification>;
