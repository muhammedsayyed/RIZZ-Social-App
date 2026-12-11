import mongoose, { HydratedDocument } from "mongoose";
import { MessageRepository, UserRepository } from "../../common/repository";
import { BadRequestException, NotfoundException } from "../../common/exception";
import { IMessage, IUser } from "../../common/interface";

const OBJECT_ID_PATTERN = /^[a-fA-F0-9]{24}$/;
const MESSAGE_MAX_LENGTH = 5000;
const HISTORY_MAX_LIMIT = 100;

type IdInput = string | mongoose.Types.ObjectId;

export class ChatService {
    private messageRepository: MessageRepository;
    private userRepository: UserRepository;

    constructor() {
        this.messageRepository = new MessageRepository();
        this.userRepository = new UserRepository();
    }

    private toObjectId(value: IdInput | undefined | null, field: string): mongoose.Types.ObjectId {
        const raw = value instanceof mongoose.Types.ObjectId ? value.toHexString() : String(value ?? "");
        if (!OBJECT_ID_PATTERN.test(raw)) {
            throw new BadRequestException(`Invalid ${field}`);
        }
        return new mongoose.Types.ObjectId(raw);
    }

    private normalizeContent(content: string | undefined | null): string {
        if (typeof content !== "string") {
            throw new BadRequestException("Message content is required");
        }
        const trimmed = content.trim();
        if (!trimmed.length) {
            throw new BadRequestException("Message content cannot be empty");
        }
        if (trimmed.length > MESSAGE_MAX_LENGTH) {
            throw new BadRequestException(`Message content cannot exceed ${MESSAGE_MAX_LENGTH} characters`);
        }
        return trimmed;
    }

    private normalizePagination(page: number = 1, limit: number = 20) {
        const safePage = Number.isInteger(page) && page > 0 ? page : 1;
        const safeLimit = Number.isInteger(limit) && limit > 0
            ? Math.min(limit, HISTORY_MAX_LIMIT)
            : 20;
        return { page: safePage, limit: safeLimit };
    }

    async sendMessage(
        sender: HydratedDocument<IUser> | IdInput,
        receiverId: IdInput,
        content: string
    ): Promise<HydratedDocument<IMessage>> {
        const senderId = sender instanceof mongoose.Types.ObjectId || typeof sender === "string"
            ? this.toObjectId(sender, "senderId")
            : this.toObjectId(sender._id, "senderId");
        const receiverObjectId = this.toObjectId(receiverId, "receiverId");
        if (senderId.equals(receiverObjectId)) {
            throw new BadRequestException("You cannot send a message to yourself");
        }
        const messageContent = this.normalizeContent(content);

        const receiver = await this.userRepository.findById({
            id: receiverObjectId,
            projection: { _id: 1 },
            options: { lean: true },
        });
        if (!receiver) {
            throw new NotfoundException("Receiver not found");
        }

        return await this.messageRepository.createOne({
            data: {
                senderId,
                receiverId: receiverObjectId,
                content: messageContent,
            },
        });
    }

    async getMessageHistory(
        currentUser: HydratedDocument<IUser> | IdInput,
        otherUserId: IdInput,
        page: number = 1,
        limit: number = 20
    ) {
        const currentUserId = currentUser instanceof mongoose.Types.ObjectId || typeof currentUser === "string"
            ? this.toObjectId(currentUser, "currentUserId")
            : this.toObjectId(currentUser._id, "currentUserId");
        const otherObjectId = this.toObjectId(otherUserId, "userId");
        const pagination = this.normalizePagination(page, limit);

        const otherUser = await this.userRepository.findById({
            id: otherObjectId,
            projection: { _id: 1 },
            options: { lean: true },
        });
        if (!otherUser) {
            throw new NotfoundException("User not found");
        }

        const filter = {
            $or: [
                { senderId: currentUserId, receiverId: otherObjectId },
                { senderId: otherObjectId, receiverId: currentUserId },
            ],
        };

        const count = await this.messageRepository.countDocuments({ filter });
        const pages = Math.ceil(count / pagination.limit);
        const docs = await this.messageRepository.find({
            filter,
            options: {
                sort: { createdAt: -1 },
                skip: (pagination.page - 1) * pagination.limit,
                limit: pagination.limit,
            },
        });

        // Storage returns newest first for pagination; chat history is read oldest first.
        return {
            messages: docs.slice().reverse(),
            page: pagination.page,
            limit: pagination.limit,
            count,
            pages,
        };
    }
}

export default new ChatService();
