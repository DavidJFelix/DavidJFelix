import {and, eq, gt, isNull} from 'drizzle-orm'
import type {BaseSQLiteDatabase} from 'drizzle-orm/sqlite-core'
import {githubConnections, sessions, users} from './schema'

export interface GitHubUser {
  githubUserId: number
  login: string
  avatarUrl: string
}

export interface User extends GitHubUser {
  id: string
  createdAt: Date
  updatedAt: Date
}

export interface GitHubTokens {
  accessTokenCiphertext: string
  accessTokenExpiresAt: Date | null
  refreshTokenCiphertext: string | null
  refreshTokenExpiresAt: Date | null
  keyVersion: number
}

export interface GitHubConnection extends GitHubTokens {
  userId: string
  updatedAt: Date
}

export interface Account {
  user: User
  connection: GitHubConnection
}

export interface SaveUserParams extends GitHubUser {
  signedInAt: Date
}

export interface SaveSignInParams {
  userId: string
  tokens: GitHubTokens
  sessionIdHash: string
  host: string
  sessionExpiresAt: Date
  signedInAt: Date
}

export interface ReadSessionParams {
  sessionIdHash: string
  host: string
  now: Date
}

export interface RevokeSessionParams {
  sessionIdHash: string
  revokedAt: Date
}

export interface DisconnectUserParams {
  userId: string
  disconnectedAt: Date
}

// A sign-in takes two calls, because the cipher needs the user id before it encrypts the tokens.
export interface AccountStore {
  // Adds the user, or updates the login and the avatar of the user with the same GitHub user id.
  saveUser: (params: SaveUserParams) => Promise<User>
  // Replaces the connection of the user and adds the session.
  saveSignIn: (params: SaveSignInParams) => Promise<void>
  readSession: (params: ReadSessionParams) => Promise<Account | undefined>
  revokeSession: (params: RevokeSessionParams) => Promise<void>
  // Ends every session of the user and deletes the GitHub connection.
  disconnectUser: (params: DisconnectUserParams) => Promise<void>
}

export function createSqliteAccountStore(db: BaseSQLiteDatabase<'async', unknown>): AccountStore {
  return {
    saveUser: async ({signedInAt, ...githubUser}) => {
      const [user] = await db
        .insert(users)
        .values({
          ...githubUser,
          id: crypto.randomUUID(),
          createdAt: signedInAt,
          updatedAt: signedInAt,
        })
        .onConflictDoUpdate({
          target: users.githubUserId,
          set: {login: githubUser.login, avatarUrl: githubUser.avatarUrl, updatedAt: signedInAt},
        })
        .returning()
      return user
    },
    saveSignIn: async ({userId, tokens, sessionIdHash, host, sessionExpiresAt, signedInAt}) => {
      const connection = {...tokens, updatedAt: signedInAt}
      await db
        .insert(githubConnections)
        .values({...connection, userId})
        .onConflictDoUpdate({target: githubConnections.userId, set: connection})
      await db.insert(sessions).values({
        idHash: sessionIdHash,
        userId,
        host,
        createdAt: signedInAt,
        expiresAt: sessionExpiresAt,
      })
    },
    readSession: async ({sessionIdHash, host, now}) => {
      const [account] = await db
        .select({user: users, connection: githubConnections})
        .from(sessions)
        .innerJoin(users, eq(users.id, sessions.userId))
        .innerJoin(githubConnections, eq(githubConnections.userId, sessions.userId))
        .where(
          and(
            eq(sessions.idHash, sessionIdHash),
            eq(sessions.host, host),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
          ),
        )
      return account
    },
    revokeSession: async ({sessionIdHash, revokedAt}) => {
      await db
        .update(sessions)
        .set({revokedAt})
        .where(and(eq(sessions.idHash, sessionIdHash), isNull(sessions.revokedAt)))
    },
    disconnectUser: async ({userId, disconnectedAt}) => {
      await db
        .update(sessions)
        .set({revokedAt: disconnectedAt})
        .where(and(eq(sessions.userId, userId), isNull(sessions.revokedAt)))
      await db.delete(githubConnections).where(eq(githubConnections.userId, userId))
    },
  }
}

interface MemorySession {
  userId: string
  host: string
  expiresAt: Date
  revokedAt?: Date
}

export function createMemoryAccountStore(): AccountStore {
  const usersById = new Map<string, User>()
  const connectionsByUserId = new Map<string, GitHubConnection>()
  const sessionsByIdHash = new Map<string, MemorySession>()
  return {
    saveUser: async ({signedInAt, ...githubUser}) => {
      const storedUser = [...usersById.values()].find(
        (user) => user.githubUserId === githubUser.githubUserId,
      )
      const user = {
        id: crypto.randomUUID(),
        createdAt: signedInAt,
        ...storedUser,
        ...githubUser,
        updatedAt: signedInAt,
      }
      usersById.set(user.id, user)
      return user
    },
    saveSignIn: async ({userId, tokens, sessionIdHash, host, sessionExpiresAt, signedInAt}) => {
      connectionsByUserId.set(userId, {...tokens, userId, updatedAt: signedInAt})
      sessionsByIdHash.set(sessionIdHash, {userId, host, expiresAt: sessionExpiresAt})
    },
    readSession: async ({sessionIdHash, host, now}) => {
      const session = sessionsByIdHash.get(sessionIdHash)
      if (session?.host !== host || session.revokedAt !== undefined || session.expiresAt <= now) {
        return undefined
      }
      const user = usersById.get(session.userId)
      const connection = connectionsByUserId.get(session.userId)
      return user === undefined || connection === undefined ? undefined : {user, connection}
    },
    revokeSession: async ({sessionIdHash, revokedAt}) => {
      const session = sessionsByIdHash.get(sessionIdHash)
      if (session !== undefined) {
        sessionsByIdHash.set(sessionIdHash, {...session, revokedAt: session.revokedAt ?? revokedAt})
      }
    },
    disconnectUser: async ({userId, disconnectedAt}) => {
      for (const [idHash, session] of sessionsByIdHash) {
        if (session.userId === userId) {
          sessionsByIdHash.set(idHash, {...session, revokedAt: session.revokedAt ?? disconnectedAt})
        }
      }
      connectionsByUserId.delete(userId)
    },
  }
}
