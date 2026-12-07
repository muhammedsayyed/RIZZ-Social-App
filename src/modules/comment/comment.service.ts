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
            // Replying to an active existing comment
            const parentComment = await this.commentRepository.findById({
                id: new mongoose.Types.ObjectId(parentId),
                options: { lean: false },
            });
            if (!parentComment || parentComment.deleted_at) {
                throw new NotfoundException("Parent comment not found");
            }

            if (postId && postId !== parentComment.postId.toString()) {
                throw new BadRequestException("Parent comment does not belong to this post");
            }

            const post = await this.postRepository.findById({
                id: parentComment.postId,
                options: { lean: false },
            });
            if (!post || post.deleted_at) throw new NotfoundException("Post not found");

            postId = parentComment.postId.toString();
            recipientId = parentComment.userId;
            notifType = "REPLY";
        } else {
            // Main comment on an active post
            if (!postId) throw new BadRequestException("Post ID is required");

            const post = await this.postRepository.findById({
                id: new mongoose.Types.ObjectId(postId),
                options: { lean: false },
            });
            if (!post || post.deleted_at) throw new NotfoundException("Post not found");

            recipientId = post.userId;
        }

        const comment = await this.commentRepository.createOne({
            data: {
                content: data.content,
                postId: new mongoose.Types.ObjectId(postId),
                userId: user._id,
                parentId: parentId ? new mongoose.Types.ObjectId(parentId) : null,
                deleted_at: null,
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
                deleted_at: null,
                created_at: new Date(),
            });
        }

        return comment;
    }

    private buildReplies(parentId: string, comments: any[]): any[] {
        const result: any[] = [];
        for (const comment of comments) {
            if (comment.parentId && comment.parentId.toString() === parentId) {
                result.push({
                    ...comment,
                    replies: this.buildReplies(comment._id.toString(), comments),
                });
            }
        }
        return result;
    }

    async getPostComments(postId: string) {
        const post = await this.postRepository.findById({
            id: new mongoose.Types.ObjectId(postId),
            options: { lean: false },
        });
        if (!post || post.deleted_at) throw new NotfoundException("Post not found");

        // Fetch all active comments/replies for this post and build nested tree
        const allComments = await this.commentRepository.find({
            filter: {
                postId: post._id,
                deleted_at: null,
            },
        });
        const plainComments = allComments.map((comment) =>
            comment.toObject ? comment.toObject() : comment
        );

        const commentsWithReplies = [];
        for (const comment of plainComments) {
            if (!comment.parentId) {
                commentsWithReplies.push({
                    ...comment,
                    replies: this.buildReplies(comment._id.toString(), plainComments),
                });
            }
        }

        return commentsWithReplies;
    }

    async getSingleComment(commentId: string) {
        const comment = await this.commentRepository.findById({
            id: new mongoose.Types.ObjectId(commentId),
            options: { lean: false },
        });
        if (!comment || comment.deleted_at) throw new NotfoundException("Comment not found");

        const post = await this.postRepository.findById({
            id: comment.postId,
            options: { lean: false },
        });
        if (!post || post.deleted_at) throw new NotfoundException("Post not found");

        const allComments = await this.commentRepository.find({
            filter: { postId: comment.postId, deleted_at: null },
        });
        const plainComments = allComments.map((item) =>
            item.toObject ? item.toObject() : item
        );

        return {
            ...comment.toObject(),
            replies: this.buildReplies(comment._id.toString(), plainComments),
        };
    }

    async updateComment(user: HydratedDocument<IUser>, commentId: string, data: { content: string }) {
        const comment = await this.commentRepository.findById({
            id: new mongoose.Types.ObjectId(commentId),
            options: { lean: false },
        });
        if (!comment || comment.deleted_at) throw new NotfoundException("Comment not found");

        const post = await this.postRepository.findById({
            id: comment.postId,
            options: { lean: false },
        });
        if (!post || post.deleted_at) throw new NotfoundException("Post not found");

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
        if (!comment || comment.deleted_at) throw new NotfoundException("Comment not found");

        const post = await this.postRepository.findById({
            id: comment.postId,
            options: { lean: false },
        });
        if (!post || post.deleted_at) throw new NotfoundException("Post not found");

        // Check if user is comment owner or post owner
        const isCommentOwner = comment.userId.toString() === user._id.toString();
        const isPostOwner = post.userId.toString() === user._id.toString();
        if (!isCommentOwner && !isPostOwner) {
            throw new ForbiddenException("Only the comment owner or post owner can delete this comment");
        }

        // Soft delete comment (triggers hook to cascade to replies and notifications)
        await this.commentRepository.findByIdAndUpdate({
            id: comment._id,
            update: { $set: { deleted_at: new Date() } },
        });

        return { message: "Comment deleted successfully" };
    }
}

export default new CommentService();
