import mongoose from "mongoose";
import { IComment } from "../../common/interface";

const commentSchema = new mongoose.Schema<IComment>({
    content: {
        type: String,
        required: true,
        trim: true,
    },
    postId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Post",
        required: true,
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    parentId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "Comment",
        default: null,
    },
}, {
    timestamps: true,
    strict: true,
    strictQuery: true,
    toJSON: { virtuals: true },
    toObject: { virtuals: true },
});

commentSchema.virtual("post_id").get(function () {
    return this.postId;
});

commentSchema.virtual("parent_id").get(function () {
    return this.parentId;
});

export const CommentModel = mongoose.models.Comment || mongoose.model<IComment>("Comment", commentSchema);
