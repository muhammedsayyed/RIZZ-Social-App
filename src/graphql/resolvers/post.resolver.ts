import mongoose from "mongoose";
import { CommentRepository, UserRepository } from "../../common/repository";
import { ForbiddenException, NotfoundException } from "../../common/exception";
import postService from "../../modules/post/post.service";
import { GraphQLContext, requireAuth } from "../context";
import {
    PRIVATE_USER_PROJECTION,
    assertNonEmptyString,
    assertObjectId,
    canViewProfile,
    normalizePagination,
} from "../helpers";

const userRepository = new UserRepository();
const commentRepository = new CommentRepository();

interface PostArgs {
    id: string;
}

interface PageArgs {
    page?: number;
    limit?: number;
}

interface CreatePostArgs {
    input: { content: string };
}

interface UpdatePostArgs {
    postId: string;
    input: { content: string };
}

interface DeletePostArgs {
    postId: string;
}

export const postResolvers = {
    Query: {
        feed: async (_parent: unknown, args: PageArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const { page, limit } = normalizePagination(args.page, args.limit);
            return await postService.getFeed({ page, limit, viewer: currentUser });
        },

        myPosts: async (_parent: unknown, args: PageArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const { page, limit } = normalizePagination(args.page, args.limit);
            return await postService.getUserPosts(currentUser, { page, limit });
        },

        post: async (_parent: unknown, args: PostArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const postId = assertObjectId(args.id, "postId");
            const post = await postService.getSinglePost(postId);
            const author = await userRepository.findById({
                id: new mongoose.Types.ObjectId(post.userId),
                projection: PRIVATE_USER_PROJECTION,
                options: { lean: true },
            });
            if (author && !canViewProfile(currentUser, author)) {
                throw new ForbiddenException("This profile is private");
            }
            return post;
        },
    },

    Mutation: {
        createPost: async (_parent: unknown, args: CreatePostArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const content = assertNonEmptyString(args.input.content, "content", { max: 5000 });
            return await postService.createPost(currentUser, { content });
        },

        updatePost: async (_parent: unknown, args: UpdatePostArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const postId = assertObjectId(args.postId, "postId");
            const content = assertNonEmptyString(args.input.content, "content", { max: 5000 });
            return await postService.updatePost(currentUser, postId, { content });
        },

        deletePost: async (_parent: unknown, args: DeletePostArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const postId = assertObjectId(args.postId, "postId");
            return await postService.deletePost(currentUser, postId);
        },
    },

    Post: {
        id: (parent: any) => parent._id?.toString() ?? parent.id?.toString(),
        userId: (parent: any) => parent.userId?.toString(),
        author: async (parent: any) => {
            const author = await userRepository.findById({
                id: new mongoose.Types.ObjectId(parent.userId),
                projection: PRIVATE_USER_PROJECTION,
                options: { lean: true },
            });
            if (!author) throw new NotfoundException("Post author not found");
            return author;
        },
        comments: async (parent: any) => {
            return await commentRepository.find({
                filter: {
                    postId: new mongoose.Types.ObjectId(parent._id),
                    parentId: null,
                    deleted_at: null,
                },
                options: { sort: { createdAt: 1 } },
            });
        },
        commentCount: async (parent: any) => {
            return await commentRepository.countDocuments({
                filter: {
                    postId: new mongoose.Types.ObjectId(parent._id),
                    deleted_at: null,
                },
            });
        },
    },
};

export type PostResolvers = typeof postResolvers;
