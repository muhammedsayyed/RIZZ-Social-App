import mongoose from "mongoose";
import { IPost } from "../../common/interface";
import { CommentModel } from "./comment.model";
import { NotificationModel } from "./notification.model";

const postSchema = new mongoose.Schema<IPost>({
    content: {
        type: String,
        required: true,
        trim: true,
    },
    userId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true,
    },
    deleted_at: {
        type: Date,
        default: null,
    },
}, {
    timestamps: true,
    strict: true,
    strictQuery: true,
});

// Hide associated comments/replies and notifications when a post is soft-deleted
async function cascadePostSoftDelete(postId: mongoose.Types.ObjectId, deletedAt: Date) {
    const comments = await CommentModel.find({
        postId,
        deleted_at: null,
    }).select("_id");
    const commentIds = comments.map((comment) => comment._id);

    if (commentIds.length > 0) {
        await CommentModel.updateMany(
            { postId, deleted_at: null },
            { $set: { deleted_at: deletedAt } },
            { skipCascade: true } as any
        );
    }

    await NotificationModel.updateMany(
        {
            target_id: { $in: [postId, ...commentIds] },
            deleted_at: null,
        },
        { $set: { deleted_at: deletedAt } }
    );
}

async function cascadePostUpdateQuery(query: mongoose.Query<any, IPost>) {
    const update = query.getUpdate() as Record<string, any> | null;
    const deletedAt = update?.deleted_at ?? update?.$set?.deleted_at;
    if (!deletedAt) return;

    const filter = { ...query.getFilter(), deleted_at: new Date(deletedAt) };
    const posts = await PostModel.find(filter).select("_id");
    for (const post of posts) {
        await cascadePostSoftDelete(post._id, new Date(deletedAt));
    }
}

// Exclude soft-deleted posts from active feeds and queries
postSchema.pre(["find", "findOne", "findOneAndUpdate", "countDocuments", "updateMany"], function () {
    if (this.getFilter().deleted_at === undefined) {
        this.where({ deleted_at: null });
    }
});

postSchema.pre("updateOne", { query: true, document: false }, function () {
    if (this.getFilter().deleted_at === undefined) {
        this.where({ deleted_at: null });
    }
});

// Trigger cascade soft delete when post is soft-deleted
postSchema.post("findOneAndUpdate", async function (doc) {
    const update = this.getUpdate() as Record<string, any> | null;
    const deletedAt = update?.deleted_at ?? update?.$set?.deleted_at;
    if (doc && deletedAt) {
        await cascadePostSoftDelete(doc._id, doc.deleted_at || new Date(deletedAt));
    }
});

postSchema.post("updateOne", { query: true, document: false }, async function () {
    await cascadePostUpdateQuery(this);
});

postSchema.post("updateMany", async function () {
    await cascadePostUpdateQuery(this);
});

postSchema.post("save", async function (doc) {
    if (doc.deleted_at) {
        await cascadePostSoftDelete(doc._id, doc.deleted_at);
    }
});

export const PostModel: mongoose.Model<IPost> =
    (mongoose.models.Post as mongoose.Model<IPost>) ||
    mongoose.model<IPost>("Post", postSchema);
