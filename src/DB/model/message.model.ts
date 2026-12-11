import mongoose, { HydratedDocument } from "mongoose";
import { IMessage } from "../../common/interface";

const messageSchema = new mongoose.Schema<IMessage>(
    {
        senderId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        receiverId: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            index: true,
        },
        content: {
            type: String,
            required: true,
            trim: true,
            minLength: 1,
            maxLength: 5000,
        },
    },
    {
        timestamps: true,
        strict: true,
        strictQuery: true,
        toJSON: { virtuals: true },
        toObject: { virtuals: true },
    }
);

// Speeds up both directions of a direct conversation lookup.
messageSchema.index({ senderId: 1, receiverId: 1, createdAt: -1 });
messageSchema.index({ receiverId: 1, senderId: 1, createdAt: -1 });

export const MessageModel: mongoose.Model<IMessage> =
    (mongoose.models.Message as mongoose.Model<IMessage>) ||
    mongoose.model<IMessage>("Message", messageSchema);

export type HMessage = HydratedDocument<IMessage>;
