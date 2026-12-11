import mongoose from "mongoose";
import { CommentRepository, PostRepository, UserRepository } from "../../common/repository";
import { ForbiddenException, NotfoundException } from "../../common/exception";
import commentService from "../../modules/comment/comment.service";
import { GraphQLContext, requireAuth } from "../context";
import {
    PRIVATE_USER_PROJECTION,
    assertNonEmptyString,
    assertObjectId,
    assertOptionalObjectId,
    badUserInput,
    canViewProfile,
} from "../helpers";

const commentRepository = new CommentRepository();
const postRepository = new PostRepository();
const userRepository = new UserRepository();

interface PostCommentsArgs {
    postId: string;
}

interface CreateCommentArgs {
    input: {
        content: string;
        postId?: string | null;
        parentId?: string | null;
    };
}

interface UpdateCommentArgs {
    commentId: string;
    input: { content: string };
}

interface DeleteCommentArgs {
    commentId: string;
}

export const commentResolvers = {
    Query: {
        postComments: async (_parent: unknown, args: PostCommentsArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const postId = assertObjectId(args.postId, "postId");
            const post = await postRepository.findById({
                id: new mongoose.Types.ObjectId(postId),
                options: { lean: true },
            });
            if (!post) throw new NotfoundException("Post not found");
            const author = await userRepository.findById({
                id: new mongoose.Types.ObjectId(post.userId),
                projection: PRIVATE_USER_PROJECTION,
                options: { lean: true },
            });
            if (author && !canViewProfile(currentUser, author)) {
                throw new ForbiddenException("This profile is private");
            }
            return await commentService.getPostComments(postId);
        },
    },

    Mutation: {
        createComment: async (_parent: unknown, args: CreateCommentArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const content = assertNonEmptyString(args.input.content, "content", { max: 5000 });
            const postId = assertOptionalObjectId(args.input.postId, "postId");
            const parentId = assertOptionalObjectId(args.input.parentId, "parentId");

            if (!postId && !parentId) {
                return badUserInput("postId or parentId is required");
            }

            const data: { content: string; postId?: string; parentId?: string | null } = { content };
            if (postId) data.postId = postId;
            if (parentId) data.parentId = parentId;

            return await commentService.createComment(currentUser, postId, data);
        },

        updateComment: async (_parent: unknown, args: UpdateCommentArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const commentId = assertObjectId(args.commentId, "commentId");
            const content = assertNonEmptyString(args.input.content, "content", { max: 5000 });
            return await commentService.updateComment(currentUser, commentId, { content });
        },

        deleteComment: async (_parent: unknown, args: DeleteCommentArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const commentId = assertObjectId(args.commentId, "commentId");
            return await commentService.deleteComment(currentUser, commentId);
        },
    },

    Comment: {
        id: (parent: any) => parent._id?.toString() ?? parent.id?.toString(),
        postId: (parent: any) => parent.postId?.toString(),
        userId: (parent: any) => parent.userId?.toString(),
        parentId: (parent: any) => parent.parentId ? parent.parentId.toString() : null,
        post: async (parent: any) => {
            const post = await postRepository.findById({
                id: new mongoose.Types.ObjectId(parent.postId),
                options: { lean: true },
            });
            if (!post) throw new NotfoundException("Post not found");
            return post;
        },
        author: async (parent: any) => {
            const author = await userRepository.findById({
                id: new mongoose.Types.ObjectId(parent.userId),
                projection: PRIVATE_USER_PROJECTION,
                options: { lean: true },
            });
            if (!author) throw new NotfoundException("Comment author not found");
            return author;
        },
        replies: async (parent: any) => {
            if (Array.isArray(parent.replies)) return parent.replies;
            return await commentRepository.find({
                filter: {
                    parentId: new mongoose.Types.ObjectId(parent._id),
                    deleted_at: null,
                },
                options: { sort: { createdAt: 1 } },
            });
        },
    },
};
