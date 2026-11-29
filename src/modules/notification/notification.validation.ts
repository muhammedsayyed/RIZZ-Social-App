import { z } from "zod";
import { generalValidationFields } from "../../common/utils";
import { LanguageEnum } from "../../common/enum";

export const getSingleNotification = (lang: LanguageEnum) => {
    return z.object({
        params: z.strictObject({
            notificationId: generalValidationFields.id(lang),
        }),
    });
};
