import { Hono } from 'hono'
import { NusaworkService } from './nusawork'

const app = new Hono()

const nusaworkService = new NusaworkService()

app.get('/', async (c) => {
  const employee = await nusaworkService.getEmployeeByEmail('fajarchan@nusa.net.id')
  return c.json(employee)
})

export default app
