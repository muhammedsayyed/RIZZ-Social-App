export const typeDefs = `#graphql
"""
ISO-8601 date time value.
"""
scalar DateTime

"""
A RIZZ user profile. Password and encrypted phone data are never exposed.
"""
type User {
  id: ID!
  firstName: String!
  lastName: String!
  username: String!
  email: String
  image: String
  coverImage: [String!]
  gender: Int!
  role: Int!
  provider: Int
  profileVisibility: Int!
  twoStepVerification: Int
  DOB: String
  followers: [User!]!
  following: [User!]!
  posts(page: Int = 1, limit: Int = 10): PostPage!
  createdAt: DateTime
  updatedAt: DateTime
}

type UserPage {
  users: [User!]!
  page: Int!
  limit: Int!
  count: Int!
  pages: Int!
}

"""
A post in the social feed. Soft-deleted posts are never returned.
"""
type Post {
  id: ID!
  content: String!
  userId: ID!
  author: User!
  comments: [Comment!]!
  commentCount: Int!
  createdAt: DateTime
  updatedAt: DateTime
}

type PostPage {
  posts: [Post!]!
  page: Int!
  limit: Int!
  count: Int!
  pages: Int!
}

"""
A comment or nested reply. Soft-deleted comments are never returned.
"""
type Comment {
  id: ID!
  content: String!
  postId: ID!
  userId: ID!
  parentId: ID
  post: Post!
  author: User!
  replies: [Comment!]!
  createdAt: DateTime
  updatedAt: DateTime
}

"""
A persisted direct message between two users.
"""
type Message {
  id: ID!
  content: String!
  senderId: ID!
  receiverId: ID!
  sender: User!
  receiver: User!
  createdAt: DateTime!
  updatedAt: DateTime
}

type MessagePage {
  messages: [Message!]!
  page: Int!
  limit: Int!
  count: Int!
  pages: Int!
}

type Notification {
  id: ID!
  recipientId: ID!
  senderId: ID!
  type: String!
  targetId: ID
  isSeen: Boolean!
  sender: User
  recipient: User
  createdAt: DateTime
}

type NotificationList {
  notifications: [Notification!]!
  unseenCount: Int!
  count: Int!
}

type MessageResult {
  message: String!
}

input UpdateProfileInput {
  firstName: String
  lastName: String
  phone: String
  DOB: String
  gender: Int
}

input CreatePostInput {
  content: String!
}

input UpdatePostInput {
  content: String!
}

input CreateCommentInput {
  content: String!
  postId: ID
  parentId: ID
}

input UpdateCommentInput {
  content: String!
}

type Query {
  "Public liveness check. Does not require authentication."
  health: String!

  "Returns the authenticated user's profile. Requires a valid access token."
  me: User!

  "Returns one user profile. Requires authentication."
  user(id: ID!): User!

  "Searches user profiles. Requires authentication."
  users(search: String!, page: Int = 1, limit: Int = 10): UserPage!

  "Returns the global post feed, newest first. Requires authentication."
  feed(page: Int = 1, limit: Int = 10): PostPage!

  "Returns the authenticated user's own posts. Requires authentication."
  myPosts(page: Int = 1, limit: Int = 10): PostPage!

  "Returns one active post. Requires authentication."
  post(id: ID!): Post!

  "Returns the active comments and nested replies for a post. Requires authentication."
  postComments(postId: ID!): [Comment!]!

  "Returns the authenticated user's active notifications and unseen count. Requires authentication."
  notifications: NotificationList!

  "Returns persisted direct-message history with another user, oldest first. Requires authentication."
  messageHistory(userId: ID!, page: Int = 1, limit: Int = 20): MessagePage!
}

type Mutation {
  "Updates the authenticated user's own profile. Requires authentication."
  updateProfile(input: UpdateProfileInput!): User!

  "Follows another user. Requires authentication."
  followUser(userId: ID!): MessageResult!

  "Unfollows another user. Requires authentication."
  unfollowUser(userId: ID!): MessageResult!

  "Creates a post for the authenticated user. Requires authentication."
  createPost(input: CreatePostInput!): Post!

  "Updates a post. Only the post owner may do this."
  updatePost(postId: ID!, input: UpdatePostInput!): Post!

  "Soft deletes a post. Only the post owner may do this."
  deletePost(postId: ID!): MessageResult!

  "Creates a comment or reply. Requires authentication."
  createComment(input: CreateCommentInput!): Comment!

  "Updates a comment. Only the comment owner may do this."
  updateComment(commentId: ID!, input: UpdateCommentInput!): Comment!

  "Soft deletes a comment and its replies. Comment owner or post owner only."
  deleteComment(commentId: ID!): MessageResult!

  "Persists a direct message and emits new_message to the receiver's personal room."
  sendMessage(receiverId: ID!, content: String!): Message!

  "Marks one notification as seen. Only its recipient may do this."
  markNotificationSeen(notificationId: ID!): Notification!

  "Marks all of the authenticated user's notifications as seen."
  markAllNotificationsSeen: MessageResult!

  "Soft deletes a notification. Only its recipient may do this."
  deleteNotification(notificationId: ID!): MessageResult!
}
`;
