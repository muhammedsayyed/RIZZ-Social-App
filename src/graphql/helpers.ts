import { GraphQLError } from "graphql";
import { ProfileVisibilityEnum } from "../common/enum";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;
const PHONE_PATTERN = /^\+[1-9]\d{1,14}$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export const PRIVATE_USER_PROJECTION = {
    password: 0,
    phone: 0,
    changeCredentialsTime: 0,
    __v: 0,
};

export const isSelfUser = (viewer: { _id?: any } | null | undefined, targetId: any): boolean => {
    if (!viewer?._id || !targetId) return false;
    return viewer._id.toString() === targetId.toString();
};

export const canViewProfile = (
    viewer: { _id?: any } | null | undefined,
    targetUser: { _id?: any; profileVisibility?: number; followers?: any[] } | null | undefined
): boolean => {
    if (!targetUser) return false;
    if (isSelfUser(viewer, targetUser._id)) return true;
    if (targetUser.profileVisibility !== ProfileVisibilityEnum.PRIVATE) return true;
    const viewerId = viewer?._id?.toString();
    if (!viewerId) return false;
    return Array.isArray(targetUser.followers)
        && targetUser.followers.some((id) => id?.toString() === viewerId);
};

export const badUserInput = (message: string): never => {
    throw new GraphQLError(message, {
        extensions: { code: "BAD_USER_INPUT" },
    });
};

export const assertObjectId = (value: unknown, field: string): string => {
    if (typeof value !== "string" || !OBJECT_ID_PATTERN.test(value)) {
        return badUserInput(`Invalid ${field}`);
    }
    return value;
};

export const assertOptionalObjectId = (value: unknown, field: string): string | undefined => {
    if (value === undefined || value === null) return undefined;
    return assertObjectId(value, field);
};

export const assertNonEmptyString = (
    value: unknown,
    field: string,
    { min = 1, max = 5000 }: { min?: number; max?: number } = {}
): string => {
    if (typeof value !== "string") {
        return badUserInput(`${field} is required`);
    }
    const trimmed = value.trim();
    if (trimmed.length < min) {
        return badUserInput(`${field} must be at least ${min} characters`);
    }
    if (trimmed.length > max) {
        return badUserInput(`${field} must be at most ${max} characters`);
    }
    return trimmed;
};

export const assertOptionalString = (
    value: unknown,
    field: string,
    { min = 1, max = 5000 }: { min?: number; max?: number } = {}
): string | undefined => {
    if (value === undefined || value === null) return undefined;
    return assertNonEmptyString(value, field, { min, max });
};

export const assertPhone = (value: unknown): string => {
    if (typeof value !== "string" || !PHONE_PATTERN.test(value)) {
        return badUserInput("Invalid phone number");
    }
    return value;
};

export const assertDateString = (value: unknown, field: string): string => {
    if (typeof value !== "string" || !DATE_PATTERN.test(value) || Number.isNaN(Date.parse(value))) {
        return badUserInput(`Invalid ${field}`);
    }
    return value;
};

export const assertGender = (value: unknown): number => {
    if (value !== 0 && value !== 1) {
        return badUserInput("Invalid gender");
    }
    return value;
};

export const normalizePagination = (
    page?: number | null,
    limit?: number | null,
    { defaultLimit = 10, maxLimit = 50 }: { defaultLimit?: number; maxLimit?: number } = {}
) => {
    const safePage = Number.isInteger(page) && (page as number) > 0 ? (page as number) : 1;
    const safeLimit = Number.isInteger(limit) && (limit as number) > 0
        ? Math.min(limit as number, maxLimit)
        : defaultLimit;
    return { page: safePage, limit: safeLimit };
};
