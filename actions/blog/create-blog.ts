'use server'

import admin from '@/lib/firebase/firebaseAdmin'
import { sendNotification } from '@/lib/firebase/sendNotification'
import type { SendNotificationResult } from '@/lib/firebase/sendNotification'

/**
 * Payload used to create a new blog
 */
export interface NewBlogPayload {
  title: string
  content: string
  authorId?: string | null
  // add other fields you need
}

export type CreateBlogResult =
  | { success: true; blogId: string; notify?: { successCount: number; failureCount: number } }
  | { success: false; error: string }

/**
 * Type guard for your SendNotificationResult union:
 *  - success case: { successCount, failureCount }
 *  - error case:  { success: false, error: string }
 */
function isSendNotificationSuccess(
  res: SendNotificationResult
): res is { successCount: number; failureCount: number } {
  return 'successCount' in res && 'failureCount' in res
}

/**
 * Utility: split an array into chunks of given size
 */
function chunkArray<T>(arr: T[], size: number): T[][] {
  const chunks: T[][] = []
  for (let i = 0; i < arr.length; i += size) {
    chunks.push(arr.slice(i, i + size))
  }
  return chunks
}

/**
 * Server action: create a new blog and notify subscribers.
 */
export async function createNewBlog(payload: NewBlogPayload): Promise<CreateBlogResult> {
  try {
    if (!payload?.title || !payload?.content) {
      return { success: false, error: 'title and content are required' }
    }

    const db = admin.firestore()

    // 1) Create the blog document
    const blogRef = await db.collection('blogs').add({
      title: payload.title,
      content: payload.content,
      authorId: payload.authorId ?? null,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    })

    // 2) Fetch subscriber tokens from 'push_subscriptions'
    // Assume each document has { endpoint: string, ... }
    const subsSnapshot = await db.collection('push_subscriptions').get()
    const tokens = subsSnapshot.docs
      .map(d => d.data()?.endpoint)
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)

    if (tokens.length === 0) {
      console.log('No subscriber tokens found — blog created without notifications.')
      return { success: true, blogId: blogRef.id }
    }

    // 3) Prepare recipients shape expected by sendNotification
    type Recipient = { endpoint: string }
    const recipients: Recipient[] = tokens.map(t => ({ endpoint: t }))

    // 4) FCM multicast limits — split into safe chunks (<= 450 tokens)
    // (FCM limit is ~500; leave margin)
    const CHUNK_SIZE = 450
    const recipientChunks = chunkArray(recipients, CHUNK_SIZE)

    let totalSuccess = 0
    let totalFailure = 0

    for (const chunk of recipientChunks) {
      // sendNotification returns SendNotificationResult
      const result: SendNotificationResult = await sendNotification(
        'New content',
        `A new blog "${payload.title}" has been posted. Check it out!`,
        chunk
      )

      if (isSendNotificationSuccess(result)) {
        totalSuccess += result.successCount
        totalFailure += result.failureCount
      } else {
        // sendNotification returned an error object for this chunk
        console.warn('sendNotification error for a chunk:', result.error)
        // we don't know counts for this chunk; continue to next chunk
      }
    }

    console.log(`Notifications aggregated: success=${totalSuccess}, failure=${totalFailure}`)

    return {
      success: true,
      blogId: blogRef.id,
      notify: { successCount: totalSuccess, failureCount: totalFailure },
    }
  } catch (error) {
    console.error('createNewBlog failed:', error)
    return { success: false, error: (error as Error).message || String(error) }
  }
}
