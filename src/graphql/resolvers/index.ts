import { dateTimeScalar } from "../scalars";
import { userResolvers } from "./user.resolver";
import { postResolvers } from "./post.resolver";
import { commentResolvers } from "./comment.resolver";
import { notificationResolvers } from "./notification.resolver";
import { chatResolvers } from "./chat.resolver";

export const resolvers = {
    DateTime: dateTimeScalar,

    Query: {
        ...userResolvers.Query,
        ...postResolvers.Query,
        ...commentResolvers.Query,
        ...notificationResolvers.Query,
        ...chatResolvers.Query,
    },

    Mutation: {
        ...userResolvers.Mutation,
        ...postResolvers.Mutation,
        ...commentResolvers.Mutation,
        ...notificationResolvers.Mutation,
        ...chatResolvers.Mutation,
    },

    User: userResolvers.User,
    Post: postResolvers.Post,
    Comment: commentResolvers.Comment,
    Notification: notificationResolvers.Notification,
    Message: chatResolvers.Message,
};
