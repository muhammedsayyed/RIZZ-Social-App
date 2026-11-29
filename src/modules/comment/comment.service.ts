import mongoose, { HydratedDocument } from "mongoose";
import { CommentRepository, PostRepository } from "../../common/repository";
import { BadRequestException, ForbiddenException, NotfoundException } from "../../common/exception";
import { IUser } from "../../common/interface";
import { NotificationModel } from "../../DB/model";

export class CommentService {
    private commentRepository: CommentRepository;
    private postRepository: PostRepository;

    constructor() {
        this.commentRepository = new CommentRepository();
        this.postRepository = new PostRepository();
    }

    async createComment(
        user: HydratedDocument<IUser>,
        postIdParam?: string,
        data: {
            content: string;
            postId?: string;
            post_id?: string;
            parentId?: string | null;
            parent_id?: string | null;
        } = { content: "" }
    ) {
        const parentId = data.parentId || data.parent_id || null;
        let postId = postIdParam || data.postId || data.post_id;
        let recipientId: mongoose.Types.ObjectId | null = null;
        let notifType = "COMMENT";

        if (parentId) {
            // Replying to an existing comment
            const parentComment = await this.commentRepository.findById({
                id: new mongoose.Types.ObjectId(parentId),
                options: { lean: false },
            });
            if (!parentComment) throw new NotfoundException("Parent comment not found");

            postId = parentComment.postId.toString();
            recipientId = parentComment.userId;
            notifType = "REPLY";
        } else {
            // Main comment on a post
            if (!postId) throw new BadRequestException("Post ID is required");

            const post = await this.postRepository.findById({
                id: new mongoose.Types.ObjectId(postId),
                options: { lean: false },
            });
            if (!post) throw new NotfoundException("Post not found");

            recipientId = post.userId;
        }

        const comment = await this.commentRepository.createOne({
            data: {
                content: data.content,
                postId: new mongoose.Types.ObjectId(postId),
                userId: user._id,
                parentId: parentId ? new mongoose.Types.ObjectId(parentId) : null,
            },
        });

        // Notify owner if commenter is not the owner
        if (recipientId && user._id.toString() !== recipientId.toString()) {
            await NotificationModel.create({
                recipient_id: recipientId,
                sender_id: user._id,
                type: notifType,
                target_id: comment._id,
                is_seen: false,
                created_at: new Date(),
            });
        }

        return comment;
    }

    async getPostComments(postId: string) {
        const post = await this.postRepository.findById({
            id: new mongoose.Types.ObjectId(postId),
            options: { lean: false },
        });
        if (!post) throw new NotfoundException("Post not found");

        // Fetch main comments (parentId is null)
        const mainComments = await this.commentRepository.find({
            filter: {
                postId: post._id,
                $or: [{ parentId: null }, { parentId: { $exists: false } }],
            },
        });

        // Attach nested replies to each main comment
        const commentsWithReplies = [];
        for (const comment of mainComments) {
            const replies = await this.commentRepository.find({
                filter: { parentId: comment._id },
            });
            commentsWithReplies.push({
                ...comment.toObject(),
                replies,
            });
        }

        return commentsWithReplies;
    }

    async getSingleComment(commentId: string) {
        const comment = await this.commentRepository.findById({
            id: new mongoose.Types.ObjectId(commentId),
            options: { lean: false },
        });
        if (!comment) throw new NotfoundException("Comment not found");

        const replies = await this.commentRepository.find({
            filter: { parentId: comment._id },
        });

        return {
            ...comment.toObject(),
            replies,
        };
    }

    async updateComment(user: HydratedDocument<IUser>, commentId: string, data: { content: string }) {
        const comment = await this.commentRepository.findById({
            id: new mongoose.Types.ObjectId(commentId),
            options: { lean: false },
        });
        if (!comment) throw new NotfoundException("Comment not found");

        // Only the comment owner can update
        if (comment.userId.toString() !== user._id.toString()) {
            throw new ForbiddenException("Only the comment owner can update this comment");
        }

        const updated = await this.commentRepository.findByIdAndUpdate({
            id: comment._id,
            update: { $set: { content: data.content } },
        });
        return updated;
    }

    async deleteComment(user: HydratedDocument<IUser>, commentId: string) {
        const comment = await this.commentRepository.findById({
            id: new mongoose.Types.ObjectId(commentId),
            options: { lean: false },
        });
        if (!comment) throw new NotfoundException("Comment not found");

        // Check if user is comment owner or post owner
        const isCommentOwner = comment.userId.toString() === user._id.toString();
        if (!isCommentOwner) {
            const post = await this.postRepository.findById({
                id: comment.postId,
                options: { lean: false },
            });
            const isPostOwner = post ? post.userId.toString() === user._id.toString() : false;
            if (!isPostOwner) {
                throw new ForbiddenException("Only the comment owner or post owner can delete this comment");
            }
        }

        // Find replies to delete along with comment
        const replies = await this.commentRepository.find({
            filter: { parentId: comment._id },
        });
        const allDeletedIds = [comment._id, ...replies.map((r) => r._id)];

        // Cascade delete replies and main comment
        await this.commentRepository.deleteMany({ filter: { parentId: comment._id } });
        await this.commentRepository.findByIdAndDelete({ id: comment._id });

        // Delete notifications linked to deleted comments
        await NotificationModel.deleteMany({
            target_id: { $in: allDeletedIds },
        });

        return { message: "Comment deleted successfully" };
    }
}

export default new CommentService();
