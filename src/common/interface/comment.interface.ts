import mongoose from "mongoose";

export interface IComment {
    _id?: mongoose.Types.ObjectId;
    content: string;
    postId: mongoose.Types.ObjectId;
    userId: mongoose.Types.ObjectId;
    parentId?: mongoose.Types.ObjectId | null;
    post_id?: mongoose.Types.ObjectId;
    parent_id?: mongoose.Types.ObjectId | null;
    replies?: IComment[];
    deleted_at?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
}
