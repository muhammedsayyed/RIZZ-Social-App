import mongoose, { HydratedDocument } from "mongoose";
import { PostRepository, UserRepository } from "../../common/repository";
import { ForbiddenException, NotfoundException } from "../../common/exception";
import { IUser } from "../../common/interface";
import { ProfileVisibilityEnum } from "../../common/enum";

export class PostService {
    private postRepository: PostRepository;
    private userRepository: UserRepository;

    constructor() {
        this.postRepository = new PostRepository();
        this.userRepository = new UserRepository();
    }

    async createPost(user: HydratedDocument<IUser>, data: { content: string }) {
        const post = await this.postRepository.createOne({
            data: {
                content: data.content,
                userId: user._id,
                deleted_at: null,
            },
        });
        return post;
    }

    async getAllPosts(user: HydratedDocument<IUser>) {
        const posts = await this.postRepository.find({
            filter: { userId: user._id, deleted_at: null },
        });
        return posts;
    }

    // Paginated global feed used by GraphQL, newest posts first
    async getFeed({
        page = 1,
        limit = 10,
        viewer,
    }: {
        page?: number;
        limit?: number;
        viewer?: HydratedDocument<IUser>;
    } = {}) {
        const filter: Record<string, any> = { deleted_at: null };
        if (viewer) {
            const privateUsers = await this.userRepository.find({
                filter: {
                    profileVisibility: ProfileVisibilityEnum.PRIVATE,
                    _id: { $ne: viewer._id },
                    followers: { $ne: viewer._id },
                },
                options: { select: "_id", lean: true },
            });
            if (privateUsers.length > 0) {
                filter.userId = { $nin: privateUsers.map((u) => u._id) };
            }
        }
        const result = await this.postRepository.paginate({
            filter,
            page,
            limit,
            options: { sort: { createdAt: -1 } },
        });
        return {
            posts: result.docs,
            page: result.currentPage,
            limit: result.limit,
            count: result.count,
            pages: result.pages,
        };
    }

    // Paginated posts for one user, newest first
    async getUserPosts(
        user: HydratedDocument<IUser>,
        { page = 1, limit = 10 }: { page?: number; limit?: number } = {}
    ) {
        const result = await this.postRepository.paginate({
            filter: { userId: user._id, deleted_at: null },
            page,
            limit,
            options: { sort: { createdAt: -1 } },
        });
        return {
            posts: result.docs,
            page: result.currentPage,
            limit: result.limit,
            count: result.count,
            pages: result.pages,
        };
    }

    async getSinglePost(postId: string) {
        const post = await this.postRepository.findById({
            id: new mongoose.Types.ObjectId(postId),
            options: { lean: false },
        });
        if (!post || post.deleted_at) throw new NotfoundException("Post not found");
        return post;
    }

    async updatePost(user: HydratedDocument<IUser>, postId: string, data: { content: string }) {
        const post = await this.postRepository.findById({
            id: new mongoose.Types.ObjectId(postId),
            options: { lean: false },
        });
        if (!post || post.deleted_at) throw new NotfoundException("Post not found");

        // Only the post owner can update
        if (post.userId.toString() !== user._id.toString()) {
            throw new ForbiddenException("Only the post owner can update this post");
        }

        const updated = await this.postRepository.findByIdAndUpdate({
            id: post._id,
            update: { $set: { content: data.content } },
        });
        return updated;
    }

    async deletePost(user: HydratedDocument<IUser>, postId: string) {
        const post = await this.postRepository.findById({
            id: new mongoose.Types.ObjectId(postId),
            options: { lean: false },
        });
        if (!post || post.deleted_at) throw new NotfoundException("Post not found");

        // Only the post owner can delete
        if (post.userId.toString() !== user._id.toString()) {
            throw new ForbiddenException("Only the post owner can delete this post");
        }

        // Soft delete post (triggers hook to hide comments, replies, and notifications)
        await this.postRepository.findByIdAndUpdate({
            id: post._id,
            update: { $set: { deleted_at: new Date() } },
        });
        return { message: "Post deleted successfully" };
    }
}

export default new PostService();
