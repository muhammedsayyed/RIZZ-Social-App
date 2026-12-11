import express from 'express'
import cors from "cors"
import { authenticationController, userController, postController, commentController, notificationController } from './modules'
import { globalErrorHandling } from './middleware'
import { PORT } from './config'
import { bootstrapDB } from './DB/connection.db'
import { graphqlMiddleware } from './graphql/server'
const app: express.Application = express();

app.use(cors(),express.json())
app.use('/graphql', graphqlMiddleware)
bootstrapDB(app,PORT)

app.all("/", async (req: express.Request, res: express.Response, next: express.NextFunction): Promise<express.Response> => {
    return res.status(200).json({ message: "Done" })
})

app.use('/auth', authenticationController)
app.use('/user', userController)
app.use('/post', postController)
app.use('/comment', commentController)
app.use('/notification', notificationController)
app.use('/notifications', notificationController)
app.use(globalErrorHandling)
