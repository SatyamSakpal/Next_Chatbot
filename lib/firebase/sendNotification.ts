'use server'

import admin from "@/lib/firebase/firebaseAdmin"
import type { messaging } from 'firebase-admin'

// Shape of a recipient object you were using
export interface Recipient {
  endpoint: string
  // you can add more fields (e.g. id, userId) if you store them
  // id?: string
}

export type SendNotificationResult =
  | { successCount: number; failureCount: number }
  | { success: false; error: string }

/**
 * Send push notification to multiple FCM tokens (recipients).
 */
export const sendNotification = async (
  title: string,
  body: string,
  recipients: Recipient[]
): Promise<SendNotificationResult> => {
  try {
    // collect tokens and remove falsy values
    const tokens = recipients.map(r => r.endpoint).filter(Boolean)

    if (tokens.length === 0) {
      return { success: false, error: 'No recipient tokens provided' }
    }

    const message: messaging.MulticastMessage = {
      tokens,
      notification: { title, body },
      // optional: add android/apns/webpush options here if needed
    }

    const response: messaging.BatchResponse = await admin.messaging().sendEachForMulticast(message)

    console.log(
      `Notification sent! Success: ${response.successCount}, Failures: ${response.failureCount}`
    )

    if (response.failureCount > 0) {
      response.responses.forEach((res, index) => {
        if (!res.success) {
          const err = res.error
          // check for unregistered token and log the problematic token
          if (err && (err as admin.FirebaseError).code === 'messaging/registration-token-not-registered') {
            console.warn(`⚠️ Invalid token found: ${tokens[index]}`)
          } else {
            console.warn(`⚠️ Failed for token ${tokens[index]} -`, err)
          }
        }
      })
    }

    return { successCount: response.successCount, failureCount: response.failureCount }
  } catch (error) {
    console.error('Error sending notifications:', error)
    return { success: false, error: (error as Error).message || String(error) }
  }
}
