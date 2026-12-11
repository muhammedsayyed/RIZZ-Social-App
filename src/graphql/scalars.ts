import { GraphQLScalarType, Kind } from "graphql";

const toIsoDate = (value: unknown): string => {
    const date = value instanceof Date ? value : new Date(value as string);
    if (Number.isNaN(date.getTime())) {
        throw new TypeError("DateTime cannot represent an invalid date");
    }
    return date.toISOString();
};

export const dateTimeScalar = new GraphQLScalarType({
    name: "DateTime",
    description: "An ISO-8601 encoded UTC date time string.",
    serialize: (value) => toIsoDate(value),
    parseValue: (value) => {
        if (typeof value !== "string" && !(value instanceof Date)) {
            throw new TypeError("DateTime must be an ISO-8601 string");
        }
        return toIsoDate(value);
    },
    parseLiteral: (ast) => {
        if (ast.kind !== Kind.STRING) {
            throw new TypeError("DateTime must be an ISO-8601 string");
        }
        return toIsoDate(ast.value);
    },
});
