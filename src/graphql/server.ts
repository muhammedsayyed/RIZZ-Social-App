import { ApolloServer } from "@apollo/server";
import { expressMiddleware } from "@as-integrations/express5";
import type { RequestHandler } from "express";
import { GraphQLError } from "graphql";
import { typeDefs } from "./typeDefs";
import { resolvers } from "./resolvers";
import { buildGraphQLContext, GraphQLContext } from "./context";
import { ApplicationException } from "../common/exception";

const codeForStatus = (status: number): string => {
    switch (status) {
        case 400:
            return "BAD_USER_INPUT";
        case 401:
            return "UNAUTHENTICATED";
        case 403:
            return "FORBIDDEN";
        case 404:
            return "NOT_FOUND";
        case 409:
            return "CONFLICT";
        case 429:
            return "TOO_MANY_REQUESTS";
        default:
            return "INTERNAL_SERVER_ERROR";
    }
};

export const apolloServer = new ApolloServer<GraphQLContext>({
    typeDefs,
    resolvers,
    formatError: (formattedError, error) => {
        const originalError = error instanceof GraphQLError ? error.originalError : error;
        if (originalError instanceof ApplicationException) {
            return {
                ...formattedError,
                message: originalError.message,
                extensions: {
                    ...formattedError.extensions,
                    code: codeForStatus(originalError.status),
                    status: originalError.status,
                },
            };
        }
        return formattedError;
    },
});

let startedMiddleware: RequestHandler | null = null;

export const graphqlMiddleware: RequestHandler = (req, res, next) => {
    if (!startedMiddleware) {
        next(new Error("GraphQL server has not started"));
        return;
    }
    return startedMiddleware(req, res, next);
};

export const startGraphQLServer = async (): Promise<void> => {
    await apolloServer.start();
    startedMiddleware = expressMiddleware(apolloServer, {
        context: buildGraphQLContext,
    });
};