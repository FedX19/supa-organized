import { redirect } from 'next/navigation'

/** The app opens on the Command Center. Signed-out visitors are sent to login from there. */
export default function Home() {
  redirect('/command')
}
