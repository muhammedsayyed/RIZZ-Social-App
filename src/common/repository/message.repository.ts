import { IMessage } from "../interface";
import { DatabaseRepository } from "./db.repository";
import { MessageModel } from "../../DB/model";

export class MessageRepository extends DatabaseRepository<IMessage> {
    constructor() {
        super(MessageModel);
    }
}
