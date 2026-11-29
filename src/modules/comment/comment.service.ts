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
        let targetPostId = postIdParam || data.postId || data.post_id;

        if (parentId) {
            const parentComment = await this.commentRepository.findById({
                id: new mongoose.Types.ObjectId(parentId),
                options: { lean: false },
            });
            if (!parentComment) throw new NotfoundException("Parent comment not found");

            targetPostId = parentComment.postId.toString();

            const comment = await this.commentRepository.createOne({
                data: {
                    content: data.content,
                    postId: parentComment.postId,
                    userId: user._id,
                    parentId: parentComment._id,
                },
            });

            // Automatically notify parent comment owner if commenter is not the owner
            if (user._id.toString() !== parentComment.userId.toString()) {
                await NotificationModel.create({
                    recipient_id: parentComment.userId,
                    sender_id: user._id,
                    type: "REPLY",
                    target_id: comment._id,
                    is_seen: false,
                    created_at: new Date(),
                });
            }

            return comment;
        }

        if (!targetPostId) {
            throw new BadRequestException("Post ID is required");
        }

        const post = await this.postRepository.findById({
            id: new mongoose.Types.ObjectId(targetPostId),
            options: { lean: false },
        });
        if (!post) throw new NotfoundException("Post not found");

        const comment = await this.commentRepository.createOne({
            data: {
                content: data.content,
                postId: post._id,
                userId: user._id,
                parentId: null,
            },
        });

        // Automatically notify post owner if commenter is not the post owner
        if (user._id.toString() !== post.userId.toString()) {
            await NotificationModel.create({
                recipient_id: post.userId,
                sender_id: user._id,
                type: "COMMENT",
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

        // Fetch main comments where parentId is null
        const mainComments = await this.commentRepository.find({
            filter: {
                postId: post._id,
                $or: [{ parentId: null }, { parentId: { $exists: false } }],
            },
        });

        // Fetch nested replies where parentId = comment.id
        const commentsWithReplies = await Promise.all(
            mainComments.map(async (comment) => {
                const replies = await this.commentRepository.find({
                    filter: { parentId: comment._id },
                });
                const commentObj = comment.toObject ? comment.toObject() : comment;
                return {
                    ...commentObj,
                    replies,
                };
            })
        );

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
        const commentObj = comment.toObject ? comment.toObject() : comment;
        return {
            ...commentObj,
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

        const isCommentOwner = comment.userId.toString() === user._id.toString();

        // If not comment owner, check if user is the post owner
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

        // Fetch replies to cascade delete
        const replies = await this.commentRepository.find({
            filter: { parentId: comment._id },
        });
        const replyIds = replies.map((r) => r._id);
        const allDeletedIds = [comment._id, ...replyIds];

        // Cascade delete replies
        if (replyIds.length > 0) {
            await this.commentRepository.deleteMany({
                filter: { parentId: comment._id },
            });
        }

        // Delete the main comment
        await this.commentRepository.findByIdAndDelete({ id: comment._id });

        // Automatically delete notifications when the original comment is deleted
        await NotificationModel.deleteMany({
            target_id: { $in: allDeletedIds },
        });

        return { message: "Comment and replies deleted successfully" };
    }
}

export default new CommentService();
