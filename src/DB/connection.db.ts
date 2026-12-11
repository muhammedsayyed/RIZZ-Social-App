import express from "express";
import { createServer } from "node:http";
import mongoose from "mongoose";
import { DB_URI } from "../config.js";
import { startGraphQLServer } from "../graphql/server";
import { initSocket } from "../socket";


export const bootstrapDB = async (app:express.Application, port:number): Promise<void> => {
  try {
    await mongoose.connect(DB_URI, { serverSelectionTimeoutMS: 30000 });
    console.log("DB Connected Successfully 🌸");

    // GraphQL and Socket.io share the same HTTP server as the REST API.
    await startGraphQLServer();
    const httpServer = createServer(app);
    initSocket(httpServer);

    httpServer.listen(port, () => console.log(`Example app listening on port ${port}!`));
  } catch (error) {
    console.log(error);
    console.log("Fail to connect on DB ❌");
  }
};
