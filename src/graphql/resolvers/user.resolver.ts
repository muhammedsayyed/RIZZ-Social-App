import mongoose, { HydratedDocument } from "mongoose";
import { UserRepository } from "../../common/repository";
import { ForbiddenException, NotfoundException } from "../../common/exception";
import { IUser } from "../../common/interface";
import userService from "../../modules/user/user.service";
import postService from "../../modules/post/post.service";
import { GraphQLContext, requireAuth } from "../context";
import {
    PRIVATE_USER_PROJECTION,
    assertGender,
    assertNonEmptyString,
    assertObjectId,
    assertOptionalString,
    assertPhone,
    assertDateString,
    badUserInput,
    canViewProfile,
    isSelfUser,
    normalizePagination,
} from "../helpers";

const userRepository = new UserRepository();

interface UserArgs {
    id: string;
}

interface UsersArgs {
    search: string;
    page?: number;
    limit?: number;
}

interface UserIdArgs {
    userId: string;
}

interface UpdateProfileArgs {
    input: {
        firstName?: string | null;
        lastName?: string | null;
        phone?: string | null;
        DOB?: string | null;
        gender?: number | null;
    };
}

interface PageArgs {
    page?: number;
    limit?: number;
}

export const userResolvers = {
    Query: {
        health: () => "ok",

        me: async (_parent: unknown, _args: unknown, context: GraphQLContext) => {
            return requireAuth(context);
        },

        user: async (_parent: unknown, args: UserArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const id = assertObjectId(args.id, "userId");
            const user = await userRepository.findById({
                id: new mongoose.Types.ObjectId(id),
                projection: PRIVATE_USER_PROJECTION,
                options: { lean: false },
            });
            if (!user) throw new NotfoundException("User not found");
            if (!canViewProfile(currentUser, user)) {
                throw new ForbiddenException("This profile is private");
            }
            return user;
        },

        users: async (_parent: unknown, args: UsersArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const search = assertNonEmptyString(args.search, "search", { max: 100 });
            const { page, limit } = normalizePagination(args.page, args.limit);
            const result = await userService.searchUsers(search, currentUser._id, page, limit);
            return {
                users: result.docs,
                page: result.currentPage,
                limit: result.limit,
                count: result.count,
                pages: result.pages,
            };
        },
    },

    Mutation: {
        updateProfile: async (_parent: unknown, args: UpdateProfileArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const input = args.input;
            const data: {
                firstName?: string;
                lastName?: string;
                phone?: string;
                DOB?: string;
                gender?: number;
            } = {};

            const firstName = assertOptionalString(input.firstName, "firstName", { min: 2, max: 25 });
            if (firstName !== undefined) data.firstName = firstName;

            const lastName = assertOptionalString(input.lastName, "lastName", { min: 2, max: 25 });
            if (lastName !== undefined) data.lastName = lastName;

            if (input.phone !== undefined && input.phone !== null) {
                data.phone = assertPhone(input.phone);
            }

            if (input.DOB !== undefined && input.DOB !== null) {
                data.DOB = assertDateString(input.DOB, "DOB");
            }

            if (input.gender !== undefined && input.gender !== null) {
                data.gender = assertGender(input.gender);
            }

            if (Object.keys(data).length === 0) {
                return badUserInput("At least one profile field is required");
            }

            return await userService.updateProfile(currentUser, data);
        },

        followUser: async (_parent: unknown, args: UserIdArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const userId = assertObjectId(args.userId, "userId");
            return await userService.followUser(currentUser, userId);
        },

        unfollowUser: async (_parent: unknown, args: UserIdArgs, context: GraphQLContext) => {
            const currentUser = requireAuth(context);
            const userId = assertObjectId(args.userId, "userId");
            return await userService.unfollowUser(currentUser, userId);
        },
    },

    User: {
        id: (parent: any) => parent._id?.toString() ?? parent.id?.toString(),
        username: (parent: any) => parent.username ?? `${parent.firstName} ${parent.lastName}`,
        email: (parent: any, _args: unknown, context: GraphQLContext) => {
            return isSelfUser(context.user, parent._id ?? parent.id) ? parent.email ?? null : null;
        },
        provider: (parent: any, _args: unknown, context: GraphQLContext) => {
            return isSelfUser(context.user, parent._id ?? parent.id) ? parent.provider ?? null : null;
        },
        twoStepVerification: (parent: any, _args: unknown, context: GraphQLContext) => {
            return isSelfUser(context.user, parent._id ?? parent.id) ? parent.twoStepVerification ?? null : null;
        },
        DOB: (parent: any, _args: unknown, context: GraphQLContext) => {
            if (!isSelfUser(context.user, parent._id ?? parent.id) || !parent.DOB) return null;
            const date = parent.DOB instanceof Date ? parent.DOB : new Date(parent.DOB);
            return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
        },
        followers: async (parent: any, _args: unknown, context: GraphQLContext) => {
            if (!canViewProfile(context.user, parent)) return [];
            const ids: mongoose.Types.ObjectId[] = parent.followers ?? [];
            if (ids.length === 0) return [];
            return await userRepository.find({
                filter: { _id: { $in: ids } },
                options: { select: "-password -phone -changeCredentialsTime -__v" },
            });
        },
        following: async (parent: any, _args: unknown, context: GraphQLContext) => {
            if (!canViewProfile(context.user, parent)) return [];
            const ids: mongoose.Types.ObjectId[] = parent.following ?? [];
            if (ids.length === 0) return [];
            return await userRepository.find({
                filter: { _id: { $in: ids } },
                options: { select: "-password -phone -changeCredentialsTime -__v" },
            });
        },
        posts: async (parent: any, args: PageArgs, context: GraphQLContext) => {
            const { page, limit } = normalizePagination(args.page, args.limit);
            if (!canViewProfile(context.user, parent)) {
                return { posts: [], page, limit, count: 0, pages: 0 };
            }
            return await postService.getUserPosts(parent as HydratedDocument<IUser>, { page, limit });
        },
    },
};
