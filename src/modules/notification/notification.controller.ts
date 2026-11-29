import { NextFunction, Response, Router } from "express";
import notificationService from "./notification.service";
import { IAuthRequest, IResponse } from "../../common/interface";
import authenticationMiddleware from "../../middleware/authentication.middleware";
import { responseFormatter, validation } from "../../middleware";
import * as validators from "./notification.validation";

const router = Router({ strict: true, caseSensitive: true });

// 1. Mark all notifications as seen at once (is_seen = true)
router.patch("/seen-all",
    authenticationMiddleware.authentication(),
    responseFormatter(
        async (req: IAuthRequest, res: Response, next: NextFunction): Promise<IResponse> => {
            const data = await notificationService.markAllAsSeen(req.user);
            return { data, status: 200 };
        }
    )
);

// 2. Fetch authenticated user's notifications (includes unseen count where is_seen = false)
router.get("/",
    authenticationMiddleware.authentication(),
    responseFormatter(
        async (req: IAuthRequest, res: Response, next: NextFunction): Promise<IResponse> => {
            const data = await notificationService.getUserNotifications(req.user);
            return { data, status: 200 };
        }
    )
);

// 3. Mark single notification as seen when clicked (is_seen = true)
router.patch("/:notificationId/seen",
    authenticationMiddleware.authentication(),
    validation(validators.getSingleNotification),
    responseFormatter(
        async (req: IAuthRequest, res: Response, next: NextFunction): Promise<IResponse> => {
            const data = await notificationService.markAsSeen(
                req.user,
                req.validate.params.notificationId
            );
            return { data, status: 200 };
        }
    )
);

router.patch("/:notificationId",
    authenticationMiddleware.authentication(),
    validation(validators.getSingleNotification),
    responseFormatter(
        async (req: IAuthRequest, res: Response, next: NextFunction): Promise<IResponse> => {
            const data = await notificationService.markAsSeen(
                req.user,
                req.validate.params.notificationId
            );
            return { data, status: 200 };
        }
    )
);

// 4. Manually delete a notification
router.delete("/:notificationId",
    authenticationMiddleware.authentication(),
    validation(validators.getSingleNotification),
    responseFormatter(
        async (req: IAuthRequest, res: Response, next: NextFunction): Promise<IResponse> => {
            const data = await notificationService.deleteNotification(
                req.user,
                req.validate.params.notificationId
            );
            return { data, status: 200 };
        }
    )
);

export default router;
