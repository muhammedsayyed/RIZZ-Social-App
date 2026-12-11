import type { Request } from "express";
import type { HydratedDocument } from "mongoose";
import type { JwtPayload } from "jsonwebtoken";
import { GraphQLError } from "graphql";
import tokenServiceInstance from "../common/security/token.security";
import { IUser } from "../common/interface";
import { RoleEnum } from "../common/enum";

export interface GraphQLContext {
    user: HydratedDocument<IUser> | null;
    payload: JwtPayload | null;
}

const extractToken = (req: Request): string | null => {
    const { authorization } = req.headers;
    if (!authorization || typeof authorization !== "string") return null;
    const token = authorization.startsWith("Bearer ")
        ? authorization.slice("Bearer ".length)
        : authorization;
    return token.trim() || null;
};

// Verifies the JWT before any resolver runs and attaches the authenticated user.
export const buildGraphQLContext = async ({ req }: { req: Request }): Promise<GraphQLContext> => {
    const token = extractToken(req);
    if (!token) {
        return { user: null, payload: null };
    }

    try {
        const { user, payload } = await tokenServiceInstance.decodeToken({
            authorization: token,
        });
        return { user, payload };
    } catch (error) {
        throw new GraphQLError("Unauthorized Account", {
            extensions: { code: "UNAUTHENTICATED" },
        });
    }
};

export const requireAuth = (context: GraphQLContext): HydratedDocument<IUser> => {
    if (!context.user) {
        throw new GraphQLError("Authentication required", {
            extensions: { code: "UNAUTHENTICATED" },
        });
    }
    return context.user;
};

export const requireAdmin = (context: GraphQLContext): HydratedDocument<IUser> => {
    const user = requireAuth(context);
    if (user.role !== RoleEnum.ADMIN) {
        throw new GraphQLError("Admin access required", {
            extensions: { code: "FORBIDDEN" },
        });
    }
    return user;
};
