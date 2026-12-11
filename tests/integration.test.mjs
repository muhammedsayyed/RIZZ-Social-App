import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import net from "node:net";
import { setTimeout as delay } from "node:timers/promises";

const require = createRequire(import.meta.url);
const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const { io: createSocket } = require("socket.io-client");

const DB_URI = "mongodb://127.0.0.1:27017/rizz_social_app_test";
const TEST_PASSWORD = "Password1!";
const GRAPHQL_PATH = "/graphql";

let PORT = 0;
let BASE = "";
let serverProcess = null;
let serverLogs = "";
let aliceToken = "";
let bobToken = "";
let carolToken = "";
let aliceId = "";
let bobId = "";
let carolId = "";

const sockets = {
  alice: null,
  bob: null,
  carol: null,
};

const getFreePort = async () => {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise((resolve) => server.close(resolve));
  return port;
};

const seedUsers = async () => {
  await mongoose.connect(DB_URI, { serverSelectionTimeoutMS: 30000 });
  await mongoose.connection.dropDatabase();

  const password = await bcrypt.hash(TEST_PASSWORD, 10);
  const common = {
    password,
    provider: 0,
    role: 0,
    gender: 0,
    profileVisibility: 0,
    twoStepVerification: 0,
    confirmEmail: new Date(),
    followers: [],
    following: [],
    createdAt: new Date(),
    updatedAt: new Date(),
  };

  const result = await mongoose.connection.db.collection("users").insertMany([
    { ...common, firstName: "Alice", lastName: "Alpha", email: "alice@rizz.test" },
    { ...common, firstName: "Bob", lastName: "Beta", email: "bob@rizz.test" },
    { ...common, firstName: "Carol", lastName: "Gamma", email: "carol@rizz.test" },
  ]);

  aliceId = result.insertedIds[0].toString();
  bobId = result.insertedIds[1].toString();
  carolId = result.insertedIds[2].toString();
};

const waitForServer = async () => {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE}/`);
      if (response.ok) return;
    } catch {
      // server is still starting
    }
    await delay(250);
  }
  throw new Error(`Server did not start.\n${serverLogs}`);
};

const startServer = async () => {
  PORT = await getFreePort();
  BASE = `http://127.0.0.1:${PORT}`;

  serverProcess = spawn(process.execPath, ["dist/main.js"], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: "development",
      PORT: String(PORT),
      DB_URI,
      CORS_ORIGIN: "https://trusted.example",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  serverProcess.stdout.on("data", (chunk) => {
    serverLogs += chunk.toString();
  });
  serverProcess.stderr.on("data", (chunk) => {
    serverLogs += chunk.toString();
  });

  await waitForServer();
};

const login = async (email) => {
  const response = await fetch(`${BASE}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });
  const json = await response.json();
  assert.equal(response.status, 200, JSON.stringify(json));
  assert.ok(json.data?.access_token, "login must return an access token");
  return json.data.access_token;
};

const gql = async (query, variables = {}, token = null) => {
  const headers = { "content-type": "application/json" };
  if (token) headers.authorization = `Bearer ${token}`;
  const response = await fetch(`${BASE}${GRAPHQL_PATH}`, {
    method: "POST",
    headers,
    body: JSON.stringify({ query, variables }),
  });
  return await response.json();
};

const gqlOk = async (query, variables = {}, token = null) => {
  const json = await gql(query, variables, token);
  assert.equal(json.errors, undefined, JSON.stringify(json.errors));
  return json.data;
};

const gqlError = async (query, variables = {}, token = null) => {
  const json = await gql(query, variables, token);
  assert.ok(Array.isArray(json.errors) && json.errors.length > 0, "expected GraphQL errors");
  return json.errors[0];
};

const rest = async (method, path, token = null, body = undefined) => {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  let json = null;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  return { status: response.status, json };
};

const createClient = (token) => {
  return createSocket(BASE, {
    autoConnect: false,
    reconnection: false,
    forceNew: true,
    transports: ["websocket"],
    auth: token ? { token } : {},
  });
};

const waitForConnect = (socket, timeout = 5000) => {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for socket connect"));
    }, timeout);
    const onConnect = () => {
      cleanup();
      resolve();
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const cleanup = () => {
      clearTimeout(timer);
      socket.off("connect", onConnect);
      socket.off("connect_error", onError);
    };
    socket.once("connect", onConnect);
    socket.once("connect_error", onError);
    socket.connect();
  });
};

const waitForConnectError = (socket, timeout = 5000) => {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Timed out waiting for socket connect_error"));
    }, timeout);
    const onError = (error) => {
      cleanup();
      resolve(error);
    };
    const onConnect = () => {
      cleanup();
      reject(new Error("Socket unexpectedly connected"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      socket.off("connect_error", onError);
      socket.off("connect", onConnect);
    };
    socket.once("connect_error", onError);
    socket.once("connect", onConnect);
    socket.connect();
  });
};

const waitForEvent = (socket, event, predicate = () => true, timeout = 5000) => {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for socket event ${event}`));
    }, timeout);
    const handler = (payload) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
};

before(async () => {
  await seedUsers();
  await startServer();
  aliceToken = await login("alice@rizz.test");
  bobToken = await login("bob@rizz.test");
  carolToken = await login("carol@rizz.test");
}, { timeout: 60000 });

after(async () => {
  for (const key of Object.keys(sockets)) {
    if (sockets[key]) {
      sockets[key].disconnect();
      sockets[key] = null;
    }
  }

  if (serverProcess && !serverProcess.killed) {
    serverProcess.kill();
    await Promise.race([
      new Promise((resolve) => serverProcess.once("exit", resolve)),
      delay(5000),
    ]);
  }

  if (mongoose.connection.readyState !== 0) {
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
}, { timeout: 30000 });

test("RIZZ GraphQL, Socket.io and REST integration suite", async (t) => {
  let alicePostId = "";
  let bobCommentId = "";
  let carolReplyId = "";
  let aliceNotificationId = "";

  await t.test("GraphQL health is public", async () => {
    const data = await gqlOk("{ health }");
    assert.equal(data.health, "ok");
  });

  await t.test("GraphQL me rejects a missing token", async () => {
    const error = await gqlError("{ me { id email } }");
    assert.equal(error.extensions.code, "UNAUTHENTICATED");
  });

  await t.test("GraphQL me rejects an invalid token", async () => {
    const error = await gqlError("{ me { id email } }", {}, "not-a-real-token");
    assert.equal(error.extensions.code, "UNAUTHENTICATED");
  });

  await t.test("GraphQL me returns the authenticated user", async () => {
    const data = await gqlOk("{ me { id email firstName lastName username } }", {}, aliceToken);
    assert.equal(data.me.id, aliceId);
    assert.equal(data.me.email, "alice@rizz.test");
    assert.equal(data.me.username, "Alice Alpha");
  });

  await t.test("GraphQL user profile query preserves the authenticated user's own email", async () => {
    const data = await gqlOk(
      "query($id:ID!){ user(id:$id){ id email firstName } }",
      { id: aliceId },
      aliceToken
    );
    assert.equal(data.user.id, aliceId);
    assert.equal(data.user.email, "alice@rizz.test");
    assert.equal(data.user.firstName, "Alice");
  });

  await t.test("GraphQL user profile query returns another profile without email", async () => {
    const data = await gqlOk(
      "query($id:ID!){ user(id:$id){ id email firstName lastName username provider twoStepVerification DOB } }",
      { id: bobId },
      aliceToken
    );
    assert.equal(data.user.id, bobId);
    assert.equal(data.user.firstName, "Bob");
    assert.equal(data.user.username, "Bob Beta");
    assert.equal(data.user.email, null);
    assert.equal(data.user.provider, null);
    assert.equal(data.user.twoStepVerification, null);
    assert.equal(data.user.DOB, null);
  });

  await t.test("GraphQL users search returns matching profiles without other users' emails", async () => {
    const data = await gqlOk(
      "query($s:String!){ users(search:$s){ count users { id firstName lastName email } } }",
      { s: "Bob" },
      aliceToken
    );
    assert.equal(data.users.count, 1);
    assert.equal(data.users.users[0].id, bobId);
    assert.equal(data.users.users[0].email, null);
  });

  await t.test("GraphQL rejects an invalid object ID", async () => {
    const error = await gqlError(
      'query { user(id:"not-an-object-id") { id } }',
      {},
      aliceToken
    );
    assert.equal(error.extensions.code, "BAD_USER_INPUT");
  });

  await t.test("GraphQL creates a post", async () => {
    const data = await gqlOk(
      "mutation($c:String!){ createPost(input:{content:$c}){ id content userId author { id firstName } commentCount } }",
      { c: "Alice GraphQL post" },
      aliceToken
    );
    assert.equal(data.createPost.content, "Alice GraphQL post");
    assert.equal(data.createPost.userId, aliceId);
    assert.equal(data.createPost.author.id, aliceId);
    assert.equal(data.createPost.commentCount, 0);
    alicePostId = data.createPost.id;
  });

  await t.test("GraphQL myPosts returns the created post", async () => {
    const data = await gqlOk(
      "{ myPosts { count posts { id content author { id } } } }",
      {},
      aliceToken
    );
    assert.ok(data.myPosts.posts.some((post) => post.id === alicePostId));
  });

  await t.test("GraphQL feed returns the post with a nested author and hides other users' emails", async () => {
    const bobFeed = await gqlOk(
      "{ feed { count posts { id content author { id firstName email } } } }",
      {},
      bobToken
    );
    const postForBob = bobFeed.feed.posts.find((item) => item.id === alicePostId);
    assert.ok(postForBob);
    assert.equal(postForBob.author.firstName, "Alice");
    assert.equal(postForBob.author.email, null);

    const aliceFeed = await gqlOk(
      "{ feed { count posts { id content author { id email } } } }",
      {},
      aliceToken
    );
    const postForAlice = aliceFeed.feed.posts.find((item) => item.id === alicePostId);
    assert.ok(postForAlice);
    assert.equal(postForAlice.author.email, "alice@rizz.test");
  });

  await t.test("GraphQL post query returns a single post", async () => {
    const data = await gqlOk(
      "query($id:ID!){ post(id:$id){ id content author { id } } }",
      { id: alicePostId },
      bobToken
    );
    assert.equal(data.post.id, alicePostId);
    assert.equal(data.post.content, "Alice GraphQL post");
  });

  await t.test("GraphQL updates the owner's post", async () => {
    const data = await gqlOk(
      "mutation($id:ID!,$c:String!){ updatePost(postId:$id,input:{content:$c}){ id content } }",
      { id: alicePostId, c: "Alice GraphQL post updated" },
      aliceToken
    );
    assert.equal(data.updatePost.content, "Alice GraphQL post updated");
  });

  await t.test("GraphQL forbids updating another user's post", async () => {
    const error = await gqlError(
      "mutation($id:ID!){ updatePost(postId:$id,input:{content:\"hijacked\"}){ id } }",
      { id: alicePostId },
      bobToken
    );
    assert.equal(error.extensions.code, "FORBIDDEN");
  });

  await t.test("GraphQL creates a comment with nested author and post", async () => {
    const data = await gqlOk(
      "mutation($p:ID!,$c:String!){ createComment(input:{postId:$p,content:$c}){ id content author { id firstName } post { id content author { id firstName } } } }",
      { p: alicePostId, c: "Bob GraphQL comment" },
      bobToken
    );
    assert.equal(data.createComment.author.id, bobId);
    assert.equal(data.createComment.post.id, alicePostId);
    assert.equal(data.createComment.post.author.id, aliceId);
    bobCommentId = data.createComment.id;
  });

  await t.test("GraphQL creates a reply and resolves nested replies", async () => {
    const reply = await gqlOk(
      "mutation($p:ID!,$parent:ID!,$c:String!){ createComment(input:{postId:$p,parentId:$parent,content:$c}){ id content parentId author { id } } }",
      { p: alicePostId, parent: bobCommentId, c: "Carol GraphQL reply" },
      carolToken
    );
    assert.equal(reply.createComment.parentId, bobCommentId);
    carolReplyId = reply.createComment.id;

    const comments = await gqlOk(
      "query($p:ID!){ postComments(postId:$p){ id content replies { id content author { id } replies { id } } } }",
      { p: alicePostId },
      aliceToken
    );
    const root = comments.postComments.find((comment) => comment.id === bobCommentId);
    assert.ok(root);
    assert.ok(root.replies.some((comment) => comment.id === carolReplyId));

    const post = await gqlOk(
      "query($id:ID!){ post(id:$id){ commentCount comments { id replies { id } } } }",
      { id: alicePostId },
      aliceToken
    );
    assert.equal(post.post.commentCount, 2);
  });

  await t.test("GraphQL rejects a comment without a postId or parentId", async () => {
    const error = await gqlError(
      'mutation { createComment(input:{content:"orphan comment"}) { id } }',
      {},
      aliceToken
    );
    assert.equal(error.extensions.code, "BAD_USER_INPUT");
  });

  await t.test("GraphQL updates the comment owner's comment", async () => {
    const data = await gqlOk(
      "mutation($id:ID!,$c:String!){ updateComment(commentId:$id,input:{content:$c}){ id content } }",
      { id: bobCommentId, c: "Bob GraphQL comment updated" },
      bobToken
    );
    assert.equal(data.updateComment.content, "Bob GraphQL comment updated");
  });

  await t.test("GraphQL forbids updating another user's comment", async () => {
    const error = await gqlError(
      "mutation($id:ID!){ updateComment(commentId:$id,input:{content:\"hijacked\"}){ id } }",
      { id: bobCommentId },
      carolToken
    );
    assert.equal(error.extensions.code, "FORBIDDEN");
  });

  await t.test("GraphQL notifications include the comment notification", async () => {
    const data = await gqlOk(
      "{ notifications { count unseenCount notifications { id type targetId senderId recipientId isSeen sender { id firstName } } } }",
      {},
      aliceToken
    );
    const notification = data.notifications.notifications.find(
      (item) => item.targetId === bobCommentId
    );
    assert.ok(notification);
    assert.equal(notification.type, "COMMENT");
    assert.equal(notification.senderId, bobId);
    assert.equal(notification.recipientId, aliceId);
    assert.equal(notification.isSeen, false);
    assert.equal(notification.sender.firstName, "Bob");
    aliceNotificationId = notification.id;
  });

  await t.test("GraphQL marks one notification as seen", async () => {
    const data = await gqlOk(
      "mutation($id:ID!){ markNotificationSeen(notificationId:$id){ id isSeen } }",
      { id: aliceNotificationId },
      aliceToken
    );
    assert.equal(data.markNotificationSeen.id, aliceNotificationId);
    assert.equal(data.markNotificationSeen.isSeen, true);
  });

  await t.test("GraphQL marks all notifications as seen", async () => {
    const marked = await gqlOk(
      "mutation { markAllNotificationsSeen { message } }",
      {},
      aliceToken
    );
    assert.match(marked.markAllNotificationsSeen.message, /marked as seen/i);

    const data = await gqlOk(
      "{ notifications { unseenCount notifications { isSeen } } }",
      {},
      aliceToken
    );
    assert.equal(data.notifications.unseenCount, 0);
    assert.ok(data.notifications.notifications.every((item) => item.isSeen === true));
  });

  await t.test("GraphQL soft deletes a notification", async () => {
    const comment = await gqlOk(
      "mutation($p:ID!,$c:String!){ createComment(input:{postId:$p,content:$c}){ id } }",
      { p: alicePostId, c: "Carol notification comment" },
      carolToken
    );
    const notification = await gqlOk(
      "{ notifications { notifications { id targetId } } }",
      {},
      aliceToken
    );
    const target = notification.notifications.notifications.find(
      (item) => item.targetId === comment.createComment.id
    );
    assert.ok(target);

    const deleted = await gqlOk(
      "mutation($id:ID!){ deleteNotification(notificationId:$id){ message } }",
      { id: target.id },
      aliceToken
    );
    assert.match(deleted.deleteNotification.message, /deleted successfully/i);

    const afterDelete = await gqlOk(
      "{ notifications { notifications { id } } }",
      {},
      aliceToken
    );
    assert.ok(!afterDelete.notifications.notifications.some((item) => item.id === target.id));
  });

  await t.test("GraphQL deletes a comment and cascades to replies and notifications", async () => {
    const deleted = await gqlOk(
      "mutation($id:ID!){ deleteComment(commentId:$id){ message } }",
      { id: bobCommentId },
      bobToken
    );
    assert.match(deleted.deleteComment.message, /deleted successfully/i);

    const comments = await gqlOk(
      "query($p:ID!){ postComments(postId:$p){ id replies { id } } }",
      { p: alicePostId },
      aliceToken
    );
    assert.ok(!comments.postComments.some((comment) => comment.id === bobCommentId));
    assert.ok(!comments.postComments.some((comment) => comment.id === carolReplyId));

    const notifications = await gqlOk(
      "{ notifications { notifications { targetId } } }",
      {},
      aliceToken
    );
    assert.ok(!notifications.notifications.notifications.some((item) => item.targetId === bobCommentId));
  });

  await t.test("GraphQL forbids deleting another user's post", async () => {
    const bobPost = await gqlOk(
      'mutation { createPost(input:{content:"Bob protected post"}) { id } }',
      {},
      bobToken
    );
    const error = await gqlError(
      "mutation($id:ID!){ deletePost(postId:$id){ message } }",
      { id: bobPost.createPost.id },
      aliceToken
    );
    assert.equal(error.extensions.code, "FORBIDDEN");

    const deleted = await gqlOk(
      "mutation($id:ID!){ deletePost(postId:$id){ message } }",
      { id: bobPost.createPost.id },
      bobToken
    );
    assert.match(deleted.deletePost.message, /deleted successfully/i);
  });

  await t.test("GraphQL soft deletes a post and hides it everywhere", async () => {
    const deleted = await gqlOk(
      "mutation($id:ID!){ deletePost(postId:$id){ message } }",
      { id: alicePostId },
      aliceToken
    );
    assert.match(deleted.deletePost.message, /deleted successfully/i);

    const myPosts = await gqlOk("{ myPosts { posts { id } } }", {}, aliceToken);
    assert.ok(!myPosts.myPosts.posts.some((post) => post.id === alicePostId));

    const feed = await gqlOk("{ feed { posts { id } } }", {}, bobToken);
    assert.ok(!feed.feed.posts.some((post) => post.id === alicePostId));

    const error = await gqlError(
      "query($id:ID!){ post(id:$id){ id } }",
      { id: alicePostId },
      aliceToken
    );
    assert.equal(error.extensions.code, "NOT_FOUND");

    const commentsError = await gqlError(
      "query($p:ID!){ postComments(postId:$p){ id } }",
      { p: alicePostId },
      aliceToken
    );
    assert.equal(commentsError.extensions.code, "NOT_FOUND");
  });

  await t.test("GraphQL updates the authenticated user's profile", async () => {
    const data = await gqlOk(
      "mutation($input:UpdateProfileInput!){ updateProfile(input:$input){ id firstName lastName } }",
      { input: { firstName: "Alicia" } },
      aliceToken
    );
    assert.equal(data.updateProfile.id, aliceId);
    assert.equal(data.updateProfile.firstName, "Alicia");

    const me = await gqlOk("{ me { firstName } }", {}, aliceToken);
    assert.equal(me.me.firstName, "Alicia");
  });

  await t.test("GraphQL follows and unfollows another user", async () => {
    const followed = await gqlOk(
      "mutation($id:ID!){ followUser(userId:$id){ message } }",
      { id: bobId },
      aliceToken
    );
    assert.match(followed.followUser.message, /followed successfully/i);

    const bob = await gqlOk(
      "query($id:ID!){ user(id:$id){ followers { id } following { id } } }",
      { id: bobId },
      aliceToken
    );
    assert.ok(bob.user.followers.some((follower) => follower.id === aliceId));

    const me = await gqlOk("{ me { following { id } } }", {}, aliceToken);
    assert.ok(me.me.following.some((followedUser) => followedUser.id === bobId));

    const unfollowed = await gqlOk(
      "mutation($id:ID!){ unfollowUser(userId:$id){ message } }",
      { id: bobId },
      aliceToken
    );
    assert.match(unfollowed.unfollowUser.message, /unfollowed successfully/i);

    const bobAfter = await gqlOk(
      "query($id:ID!){ user(id:$id){ followers { id } } }",
      { id: bobId },
      aliceToken
    );
    assert.ok(!bobAfter.user.followers.some((follower) => follower.id === aliceId));
  });

  await t.test("GraphQL rejects empty post content", async () => {
    const error = await gqlError(
      'mutation { createPost(input:{content:"   "}) { id } }',
      {},
      aliceToken
    );
    assert.equal(error.extensions.code, "BAD_USER_INPUT");
  });

  await t.test("GraphQL enforces profileVisibility for private profiles across queries and feed", async () => {
    const carolPost = await gqlOk(
      'mutation { createPost(input:{content:"Carol private post"}) { id } }',
      {},
      carolToken
    );
    const carolPostId = carolPost.createPost.id;

    // Set Carol's profile to PRIVATE via existing REST settings endpoint
    const setPrivate = await rest("PATCH", "/user/settings", carolToken, { profileVisibility: 1 });
    assert.equal(setPrivate.status, 200);

    // Owner can still read own profile and email
    const selfMe = await gqlOk("{ me { id email profileVisibility } }", {}, carolToken);
    assert.equal(selfMe.me.email, "carol@rizz.test");
    assert.equal(selfMe.me.profileVisibility, 1);

    // Non-follower (Bob) is blocked from profile, post, postComments, and feed
    const userErr = await gqlError(
      "query($id:ID!){ user(id:$id){ id } }",
      { id: carolId },
      bobToken
    );
    assert.equal(userErr.extensions.code, "FORBIDDEN");

    const postErr = await gqlError(
      "query($id:ID!){ post(id:$id){ id } }",
      { id: carolPostId },
      bobToken
    );
    assert.equal(postErr.extensions.code, "FORBIDDEN");

    const commentsErr = await gqlError(
      "query($p:ID!){ postComments(postId:$p){ id } }",
      { p: carolPostId },
      bobToken
    );
    assert.equal(commentsErr.extensions.code, "FORBIDDEN");

    const bobFeed = await gqlOk("{ feed { posts { id } } }", {}, bobToken);
    assert.ok(!bobFeed.feed.posts.some((item) => item.id === carolPostId));

    // Follower (Alice) can view profile and post in feed, still without email
    await gqlOk("mutation($id:ID!){ followUser(userId:$id){ message } }", { id: carolId }, aliceToken);
    const carolForFollower = await gqlOk(
      "query($id:ID!){ user(id:$id){ id email } }",
      { id: carolId },
      aliceToken
    );
    assert.equal(carolForFollower.user.id, carolId);
    assert.equal(carolForFollower.user.email, null);

    const aliceFeed = await gqlOk("{ feed { posts { id author { email } } } }", {}, aliceToken);
    const seenPost = aliceFeed.feed.posts.find((item) => item.id === carolPostId);
    assert.ok(seenPost);
    assert.equal(seenPost.author.email, null);

    // Cleanup: unfollow Carol, restore public visibility, soft-delete temporary post
    await gqlOk("mutation($id:ID!){ unfollowUser(userId:$id){ message } }", { id: carolId }, aliceToken);
    await rest("PATCH", "/user/settings", carolToken, { profileVisibility: 0 });
    await gqlOk("mutation($id:ID!){ deletePost(postId:$id){ message } }", { id: carolPostId }, carolToken);
  });

  await t.test("GraphQL sendMessage prevents sending a message to yourself", async () => {
    const error = await gqlError(
      "mutation($r:ID!,$c:String!){ sendMessage(receiverId:$r,content:$c){ id } }",
      { r: aliceId, c: "self message" },
      aliceToken
    );
    assert.equal(error.extensions.code, "BAD_USER_INPUT");
    assert.match(error.message, /yourself/i);
  });

  await t.test("GraphQL sendMessage persists a direct message", async () => {
    const data = await gqlOk(
      "mutation($r:ID!,$c:String!){ sendMessage(receiverId:$r,content:$c){ id content senderId receiverId sender { id firstName } receiver { id firstName } } }",
      { r: bobId, c: "GraphQL private hello" },
      aliceToken
    );
    assert.equal(data.sendMessage.senderId, aliceId);
    assert.equal(data.sendMessage.receiverId, bobId);
    assert.equal(data.sendMessage.sender.id, aliceId);
    assert.equal(data.sendMessage.receiver.id, bobId);
  });

  await t.test("GraphQL messageHistory is scoped to the two users", async () => {
    const data = await gqlOk(
      "query($u:ID!){ messageHistory(userId:$u){ count messages { id content } } }",
      { u: aliceId },
      carolToken
    );
    assert.equal(data.messageHistory.count, 0);
  });

  await t.test("GraphQL messageHistory resolves persisted sender and receiver", async () => {
    const data = await gqlOk(
      "query($u:ID!){ messageHistory(userId:$u){ count page pages messages { id content senderId receiverId sender { id firstName email } receiver { id firstName email } } } }",
      { u: bobId },
      aliceToken
    );
    assert.ok(data.messageHistory.count >= 1);
    const message = data.messageHistory.messages.find(
      (item) => item.content === "GraphQL private hello"
    );
    assert.ok(message);
    assert.equal(message.sender.id, aliceId);
    assert.equal(message.receiver.id, bobId);
    // Nested message users follow the same email rules as every other User field.
    assert.equal(message.sender.email, "alice@rizz.test");
    assert.equal(message.receiver.email, null);
  });

  await t.test("Socket.io rejects a connection without a token", async () => {
    const socket = createClient(null);
    const error = await waitForConnectError(socket);
    assert.match(error.message, /Unauthorized/i);
    socket.close();
  });

  await t.test("Socket.io rejects a connection with an invalid token", async () => {
    const socket = createClient("invalid-token");
    const error = await waitForConnectError(socket);
    assert.match(error.message, /Unauthorized/i);
    socket.close();
  });

  await t.test("Socket.io authenticates a user and emits user_online", async () => {
    sockets.alice = createClient(aliceToken);
    const online = waitForEvent(sockets.alice, "user_online", (event) => event.userId === aliceId);
    await waitForConnect(sockets.alice);
    const event = await online;
    assert.equal(event.userId, aliceId);
    assert.equal(event.online, true);
  });

  await t.test("Socket.io emits user_online for a second connected user", async () => {
    const online = waitForEvent(sockets.alice, "user_online", (event) => event.userId === bobId);
    sockets.bob = createClient(bobToken);
    await waitForConnect(sockets.bob);
    const event = await online;
    assert.equal(event.userId, bobId);
  });

  await t.test("Socket.io emits user_online for a third connected user", async () => {
    const online = waitForEvent(sockets.alice, "user_online", (event) => event.userId === carolId);
    sockets.carol = createClient(carolToken);
    await waitForConnect(sockets.carol);
    const event = await online;
    assert.equal(event.userId, carolId);
  });

  await t.test("Socket.io delivers new_message only to the receiver's room", async () => {
    const bobMessages = [];
    const aliceMessages = [];
    const carolMessages = [];
    const onBob = (message) => bobMessages.push(message);
    const onAlice = (message) => aliceMessages.push(message);
    const onCarol = (message) => carolMessages.push(message);
    sockets.bob.on("new_message", onBob);
    sockets.alice.on("new_message", onAlice);
    sockets.carol.on("new_message", onCarol);

    const bobMessage = waitForEvent(
      sockets.bob,
      "new_message",
      (message) => message.content === "socket private hello"
    );
    const acknowledgement = await new Promise((resolve) => {
      sockets.alice.emit(
        "send_message",
        { receiverId: bobId, content: "socket private hello" },
        resolve
      );
    });
    const delivered = await bobMessage;
    await delay(250);

    assert.equal(acknowledgement.status, "ok");
    assert.equal(delivered.senderId, aliceId);
    assert.equal(delivered.receiverId, bobId);
    assert.equal(bobMessages.filter((message) => message.content === "socket private hello").length, 1);
    assert.equal(aliceMessages.filter((message) => message.content === "socket private hello").length, 0);
    assert.equal(carolMessages.filter((message) => message.content === "socket private hello").length, 0);

    sockets.bob.off("new_message", onBob);
    sockets.alice.off("new_message", onAlice);
    sockets.carol.off("new_message", onCarol);
  });

  await t.test("Socket.io messages persist in MongoDB and appear in GraphQL history", async () => {
    const history = await gqlOk(
      "query($u:ID!){ messageHistory(userId:$u){ messages { id content senderId receiverId } } }",
      { u: bobId },
      aliceToken
    );
    const message = history.messageHistory.messages.find(
      (item) => item.content === "socket private hello"
    );
    assert.ok(message);
    assert.equal(message.senderId, aliceId);
    assert.equal(message.receiverId, bobId);

    const persisted = await mongoose.connection.db.collection("messages").findOne({
      content: "socket private hello",
    });
    assert.ok(persisted);
    assert.equal(persisted.senderId.toString(), aliceId);
    assert.equal(persisted.receiverId.toString(), bobId);
  });

  await t.test("Socket.io rejects untrusted CORS origins and accepts configured origin", async () => {
    const rejected = await fetch(`${BASE}/socket.io/?EIO=4&transport=polling`, {
      headers: { origin: "https://untrusted.example" },
    });
    assert.equal(rejected.headers.get("access-control-allow-origin"), null);

    const allowed = await fetch(`${BASE}/socket.io/?EIO=4&transport=polling`, {
      headers: { origin: "https://trusted.example" },
    });
    assert.equal(allowed.headers.get("access-control-allow-origin"), "https://trusted.example");
  });

  await t.test("Socket.io reports an invalid private receiver to the sender", async () => {
    const acknowledgement = await new Promise((resolve) => {
      sockets.alice.emit(
        "send_message",
        { receiverId: "not-an-object-id", content: "should fail" },
        resolve
      );
    });
    assert.equal(acknowledgement.status, "error");
    assert.match(acknowledgement.error, /Invalid receiverId/i);
  });

  await t.test("Socket.io forwards typing only to the target user", async () => {
    const carolTyping = [];
    const onCarolTyping = (event) => carolTyping.push(event);
    sockets.carol.on("user_typing", onCarolTyping);

    const bobTyping = waitForEvent(
      sockets.bob,
      "user_typing",
      (event) => event.senderId === aliceId && event.receiverId === bobId
    );
    sockets.alice.emit("typing", { receiverId: bobId, isTyping: true });
    const event = await bobTyping;
    await delay(200);

    assert.equal(event.senderId, aliceId);
    assert.equal(event.receiverId, bobId);
    assert.equal(event.isTyping, true);
    assert.equal(carolTyping.length, 0);

    sockets.carol.off("user_typing", onCarolTyping);
  });

  await t.test("Socket.io forwards typing stop events", async () => {
    const bobTyping = waitForEvent(
      sockets.bob,
      "user_typing",
      (event) => event.senderId === aliceId && event.isTyping === false
    );
    sockets.alice.emit("typing", { receiverId: bobId, isTyping: false });
    const event = await bobTyping;
    assert.equal(event.isTyping, false);
  });

  await t.test("Socket.io prevents sending a message to yourself", async () => {
    const beforeCount = await mongoose.connection.db.collection("messages").countDocuments({
      senderId: new mongoose.Types.ObjectId(aliceId),
      receiverId: new mongoose.Types.ObjectId(aliceId),
    });
    const acknowledgement = await new Promise((resolve) => {
      sockets.alice.emit(
        "send_message",
        { receiverId: aliceId, content: "socket self hello" },
        resolve
      );
    });
    assert.equal(acknowledgement.status, "error");
    assert.match(acknowledgement.error, /yourself/i);
    const afterCount = await mongoose.connection.db.collection("messages").countDocuments({
      senderId: new mongoose.Types.ObjectId(aliceId),
      receiverId: new mongoose.Types.ObjectId(aliceId),
    });
    assert.equal(afterCount, beforeCount);
  });

  await t.test("Socket.io ignores typing to a nonexistent user", async () => {
    const missingUserId = new mongoose.Types.ObjectId().toString();
    const received = [];
    const onBobTyping = (e) => received.push(e);
    const onCarolTyping = (e) => received.push(e);
    sockets.bob.on("user_typing", onBobTyping);
    sockets.carol.on("user_typing", onCarolTyping);

    sockets.alice.emit("typing", { receiverId: missingUserId, isTyping: true });
    await delay(250);
    assert.equal(received.length, 0);

    sockets.bob.off("user_typing", onBobTyping);
    sockets.carol.off("user_typing", onCarolTyping);
  });

  await t.test("Socket.io keeps user online until their last socket disconnects", async () => {
    const offlineEvents = [];
    const onOffline = (event) => {
      if (event.userId === aliceId) offlineEvents.push(event);
    };
    sockets.bob.on("user_offline", onOffline);

    const duplicateOnlineEvents = [];
    const onAliceOnline = (event) => {
      if (event.userId === aliceId) duplicateOnlineEvents.push(event);
    };
    sockets.bob.on("user_online", onAliceOnline);

    const aliceSecond = createClient(aliceToken);
    await waitForConnect(aliceSecond);
    await delay(250);
    assert.equal(duplicateOnlineEvents.length, 0, "a second socket must not re-emit user_online");

    const firstMsg = waitForEvent(sockets.alice, "new_message", (m) => m.content === "multi-socket hello");
    const secondMsg = waitForEvent(aliceSecond, "new_message", (m) => m.content === "multi-socket hello");
    sockets.bob.emit("send_message", { receiverId: aliceId, content: "multi-socket hello" });
    await Promise.all([firstMsg, secondMsg]);

    // Disconnect only the second socket -> Alice must stay online
    aliceSecond.disconnect();
    await delay(250);
    assert.equal(offlineEvents.length, 0);

    // Disconnect Alice's remaining socket -> now user_offline fires
    const finalOffline = waitForEvent(sockets.bob, "user_offline", (e) => e.userId === aliceId);
    sockets.alice.disconnect();
    sockets.alice = null;
    const event = await finalOffline;
    assert.equal(event.online, false);

    sockets.bob.off("user_offline", onOffline);
    sockets.bob.off("user_online", onAliceOnline);

    // Reconnect Alice for remaining tests
    sockets.alice = createClient(aliceToken);
    await waitForConnect(sockets.alice);
  });

  await t.test("Socket.io emits user_offline when the user disconnects", async () => {
    const aliceOffline = waitForEvent(
      sockets.alice,
      "user_offline",
      (event) => event.userId === bobId
    );
    const carolOffline = waitForEvent(
      sockets.carol,
      "user_offline",
      (event) => event.userId === bobId
    );

    sockets.bob.disconnect();
    sockets.bob = null;

    const aliceEvent = await aliceOffline;
    const carolEvent = await carolOffline;
    assert.equal(aliceEvent.online, false);
    assert.equal(carolEvent.userId, bobId);
  });

  await t.test("GraphQL sendMessage pushes new_message only to the receiver", async () => {
    sockets.bob = createClient(bobToken);
    await waitForConnect(sockets.bob);

    const carolMessages = [];
    const onCarol = (message) => carolMessages.push(message);
    sockets.carol.on("new_message", onCarol);

    const bobMessage = waitForEvent(
      sockets.bob,
      "new_message",
      (message) => message.content === "GraphQL socket push"
    );
    const data = await gqlOk(
      "mutation($r:ID!,$c:String!){ sendMessage(receiverId:$r,content:$c){ id content } }",
      { r: bobId, c: "GraphQL socket push" },
      aliceToken
    );
    const delivered = await bobMessage;
    await delay(250);

    assert.equal(data.sendMessage.content, "GraphQL socket push");
    assert.equal(delivered.content, "GraphQL socket push");
    assert.equal(carolMessages.filter((message) => message.content === "GraphQL socket push").length, 0);

    sockets.carol.off("new_message", onCarol);
  });

  await t.test("REST rejects protected routes without a token", async () => {
    const response = await rest("GET", "/post");
    assert.equal(response.status, 401);
    assert.equal(response.json.error_message, "Unauthorized Account");
  });

  await t.test("REST post CRUD still works end to end", async () => {
    const created = await rest("POST", "/post", aliceToken, { content: "REST post" });
    assert.equal(created.status, 201);
    const postId = created.json.data._id;

    const read = await rest("GET", `/post/${postId}`, aliceToken);
    assert.equal(read.status, 200);
    assert.equal(read.json.data.content, "REST post");

    const updated = await rest("PATCH", `/post/${postId}`, aliceToken, { content: "REST post updated" });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.data.content, "REST post updated");

    const forbidden = await rest("PATCH", `/post/${postId}`, bobToken, { content: "hijacked" });
    assert.equal(forbidden.status, 403);

    const deleted = await rest("DELETE", `/post/${postId}`, aliceToken);
    assert.equal(deleted.status, 200);

    const afterDelete = await rest("GET", `/post/${postId}`, aliceToken);
    assert.equal(afterDelete.status, 404);
  });

  await t.test("REST comment and reply CRUD still works", async () => {
    const post = await rest("POST", "/post", aliceToken, { content: "REST comments post" });
    const postId = post.json.data._id;

    const comment = await rest("POST", `/comment/${postId}`, bobToken, { content: "REST comment" });
    assert.equal(comment.status, 201);
    const commentId = comment.json.data._id;

    const reply = await rest("POST", `/comment/${postId}`, carolToken, {
      content: "REST reply",
      parentId: commentId,
    });
    assert.equal(reply.status, 201);

    const comments = await rest("GET", `/comment/post/${postId}`, aliceToken);
    assert.equal(comments.status, 200);
    const root = comments.json.data.find((item) => item._id === commentId);
    assert.ok(root);
    assert.equal(root.replies.length, 1);

    const updated = await rest("PATCH", `/comment/${commentId}`, bobToken, {
      content: "REST comment updated",
    });
    assert.equal(updated.status, 200);
    assert.equal(updated.json.data.content, "REST comment updated");

    const deleted = await rest("DELETE", `/comment/${commentId}`, bobToken);
    assert.equal(deleted.status, 200);

    const afterDelete = await rest("GET", `/comment/post/${postId}`, aliceToken);
    assert.equal(afterDelete.status, 200);
    assert.deepEqual(afterDelete.json.data, []);
  });

  await t.test("REST notification CRUD and ownership checks still work", async () => {
    const post = await rest("POST", "/post", aliceToken, { content: "REST notifications post" });
    const postId = post.json.data._id;
    const comment = await rest("POST", `/comment/${postId}`, bobToken, {
      content: "REST notification comment",
    });
    const commentId = comment.json.data._id;

    const list = await rest("GET", "/notification", aliceToken);
    assert.equal(list.status, 200);
    const notification = list.json.data.notifications.find(
      (item) => String(item.target_id) === commentId
    );
    assert.ok(notification);
    const notificationId = notification._id;

    const seen = await rest("PATCH", `/notification/${notificationId}/seen`, aliceToken);
    assert.equal(seen.status, 200);
    assert.equal(seen.json.data.is_seen, true);

    const seenAll = await rest("PATCH", "/notification/seen-all", aliceToken);
    assert.equal(seenAll.status, 200);

    const forbidden = await rest("PATCH", `/notification/${notificationId}`, carolToken);
    assert.equal(forbidden.status, 403);

    const deleted = await rest("DELETE", `/notification/${notificationId}`, aliceToken);
    assert.equal(deleted.status, 200);

    const afterDelete = await rest("GET", "/notification", aliceToken);
    assert.equal(afterDelete.status, 200);
    assert.ok(
      !afterDelete.json.data.notifications.some((item) => item._id === notificationId)
    );
  });

  await t.test("REST post soft delete cascades to comments and notifications", async () => {
    const post = await rest("POST", "/post", aliceToken, { content: "REST cascade post" });
    const postId = post.json.data._id;
    const comment = await rest("POST", `/comment/${postId}`, bobToken, {
      content: "REST cascade comment",
    });
    const commentId = comment.json.data._id;
    await rest("POST", `/comment/${postId}`, carolToken, {
      content: "REST cascade reply",
      parentId: commentId,
    });

    const before = await rest("GET", "/notification", aliceToken);
    assert.ok(
      before.json.data.notifications.some((item) => String(item.target_id) === commentId)
    );

    const deleted = await rest("DELETE", `/post/${postId}`, aliceToken);
    assert.equal(deleted.status, 200);

    const comments = await rest("GET", `/comment/post/${postId}`, aliceToken);
    assert.equal(comments.status, 404);

    const after = await rest("GET", "/notification", aliceToken);
    assert.ok(
      !after.json.data.notifications.some((item) => String(item.target_id) === commentId)
    );
  });

  await t.test("REST rejects an invalid object ID", async () => {
    const response = await rest("GET", "/post/not-an-object-id", aliceToken);
    assert.equal(response.status, 400);
    assert.equal(response.json.error_message, "Validation Error");
  });
});
