import mongoose from "mongoose";

export interface IPost {
    _id?: mongoose.Types.ObjectId;
    content: string;
    userId: mongoose.Types.ObjectId;
    deleted_at?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
}
