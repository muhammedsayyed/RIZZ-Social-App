import mongoose from "mongoose";
import { IComment } from "../../common/interface";
import { NotificationModel } from "./notification.model";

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
    deleted_at: {
        type: Date,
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

// Cascade soft delete to child replies and clean up triggered notifications
async function cascadeCommentSoftDelete(commentId: mongoose.Types.ObjectId, deletedAt: Date) {
    const allIds: mongoose.Types.ObjectId[] = [commentId];
    let parentIds: mongoose.Types.ObjectId[] = [commentId];

    while (parentIds.length > 0) {
        const children = await CommentModel.find({
            parentId: { $in: parentIds },
            deleted_at: null,
        }).select("_id");

        if (children.length === 0) break;

        const childIds = children.map((child) => child._id);
        allIds.push(...childIds);
        parentIds = childIds;
    }

    const replyIds = allIds.slice(1);
    if (replyIds.length > 0) {
        await CommentModel.updateMany(
            { _id: { $in: replyIds }, deleted_at: null },
            { $set: { deleted_at: deletedAt } },
            { skipCascade: true } as any
        );
    }

    await NotificationModel.updateMany(
        { target_id: { $in: allIds }, deleted_at: null },
        { $set: { deleted_at: deletedAt } }
    );
}

async function cascadeCommentUpdateQuery(query: mongoose.Query<any, IComment>) {
    if ((query.getOptions() as any)?.skipCascade) return;

    const update = query.getUpdate() as Record<string, any> | null;
    const deletedAt = update?.deleted_at ?? update?.$set?.deleted_at;
    if (!deletedAt) return;

    const filter = { ...query.getFilter(), deleted_at: new Date(deletedAt) };
    const comments = await CommentModel.find(filter).select("_id");
    for (const comment of comments) {
        await cascadeCommentSoftDelete(comment._id, new Date(deletedAt));
    }
}

// Exclude soft-deleted comments and replies from active queries
commentSchema.pre(["find", "findOne", "findOneAndUpdate", "countDocuments", "updateMany"], function () {
    if (this.getFilter().deleted_at === undefined) {
        this.where({ deleted_at: null });
    }
});

commentSchema.pre("updateOne", { query: true, document: false }, function () {
    if (this.getFilter().deleted_at === undefined) {
        this.where({ deleted_at: null });
    }
});

// Trigger cascade soft delete when comment is updated with deleted_at
commentSchema.post("findOneAndUpdate", async function (doc) {
    const update = this.getUpdate() as Record<string, any> | null;
    const deletedAt = update?.deleted_at ?? update?.$set?.deleted_at;
    if (doc && deletedAt) {
        await cascadeCommentSoftDelete(doc._id, doc.deleted_at || new Date(deletedAt));
    }
});

commentSchema.post("updateOne", { query: true, document: false }, async function () {
    await cascadeCommentUpdateQuery(this);
});

commentSchema.post("updateMany", async function () {
    await cascadeCommentUpdateQuery(this);
});

commentSchema.post("save", async function (doc) {
    if (doc.deleted_at) {
        await cascadeCommentSoftDelete(doc._id, doc.deleted_at);
    }
});

export const CommentModel: mongoose.Model<IComment> =
    (mongoose.models.Comment as mongoose.Model<IComment>) ||
    mongoose.model<IComment>("Comment", commentSchema);
