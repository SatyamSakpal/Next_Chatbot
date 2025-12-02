'use server'

import admin from 'firebase-admin'

// initialize admin SDK only once across hot reloads / lambda invocations
if (!admin.apps.length) {
  const serviceAccount = process.env.FIREBASE_PRIVATE_KEY
    ? JSON.parse(process.env.FIREBASE_PRIVATE_KEY)
    : undefined

  if (serviceAccount) {
    admin.initializeApp({
      credential: admin.credential.cert(serviceAccount),
    })
  } else {
    // fallback to Application Default Credentials (GCE / Cloud Run / etc)
    admin.initializeApp()
  }
}

const db = admin.firestore()

// Purpose: Save the retrieved FCM token into Firestore (upsert behavior)
export const saveFcmToken = async (token: string) => {
  try {
    if (!token) {
      return { success: false, error: 'No token provided' }
    }

    // look for an existing doc with this endpoint
    const q = db.collection('push_subscriptions').where('endpoint', '==', token).limit(1)
    const snapshot = await q.get()

    const now = admin.firestore.FieldValue.serverTimestamp()

    if (!snapshot.empty) {
      // update the first matched document
      const doc = snapshot.docs[0]
      await doc.ref.update({
        endpoint: token,
        updatedAt: now,
      })

      return { success: true, message: 'FCM token updated' }
    } else {
      // create a new document
      await db.collection('push_subscriptions').add({
        endpoint: token,
        createdAt: now,
        updatedAt: now,
      })

      return { success: true, message: 'FCM token saved successfully' }
    }
  } catch (error) {
    console.log('Error saving FCM token:', error)
    return { success: false, error: error instanceof Error ? error.message : String(error) }
  }
}
