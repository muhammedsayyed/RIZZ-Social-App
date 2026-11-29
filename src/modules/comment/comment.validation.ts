import { z } from "zod";
import { generalValidationFields } from "../../common/utils";
import { LanguageEnum } from "../../common/enum";

export const createComment = (lang: LanguageEnum) => {
    return z.object({
        params: z.object({
            postId: generalValidationFields.id(lang).optional(),
        }).optional(),
        body: z.object({
            content: z.string().trim().min(1),
            postId: generalValidationFields.id(lang).optional(),
            post_id: generalValidationFields.id(lang).optional(),
            parentId: generalValidationFields.id(lang).nullable().optional(),
            parent_id: generalValidationFields.id(lang).nullable().optional(),
        }),
    });
};

export const getPostComments = (lang: LanguageEnum) => {
    return z.object({
        params: z.strictObject({
            postId: generalValidationFields.id(lang),
        }),
    });
};

export const getSingleComment = (lang: LanguageEnum) => {
    return z.object({
        params: z.strictObject({
            commentId: generalValidationFields.id(lang),
        }),
    });
};

export const updateComment = (lang: LanguageEnum) => {
    return z.object({
        params: z.strictObject({
            commentId: generalValidationFields.id(lang),
        }),
        body: z.strictObject({
            content: z.string().trim().min(1),
        }),
    });
};

export const deleteComment = (lang: LanguageEnum) => {
    return z.object({
        params: z.strictObject({
            commentId: generalValidationFields.id(lang),
        }),
    });
};
