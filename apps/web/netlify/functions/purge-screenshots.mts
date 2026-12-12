// Netlify scheduled function: calls the purge route daily (Vercel uses vercel.json crons instead).
export default async () => {
  const res = await fetch(`${process.env.URL}/api/cron/purge-screenshots`, {
    headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
  })
  console.log('purge-screenshots', res.status, await res.text())
}

export const config = { schedule: '@daily' }
