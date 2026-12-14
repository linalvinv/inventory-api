import type { Organization, User } from '../models'
import type { RequestHandler } from 'express'
import pool = require('../config/database')
import http = require('./http')
import auth = require('../services/auth')

declare global {
  namespace Express {
    interface Locals {
      user: User
      organization: Organization
    }
  }
}

const requireUser: RequestHandler = async (request, response, next) => {
  const user = await auth.currentUser(request)
  if (!user) throw new http.HttpError(401, 'Sign in to continue')
  response.locals.user = user
  next()
}

const requireOrganization: RequestHandler = async (request, response, next) => {
  const id = http.id.parse(request.params.organizationId)
  const result = await pool.query<Organization>(
    `SELECT o.id, o.name, m.role
     FROM organizations o JOIN organization_members m ON m.organization_id = o.id
     WHERE o.id = $1 AND m.user_id = $2`,
    [id, response.locals.user.id],
  )
  const organization = result.rows[0]
  if (!organization) throw new http.HttpError(404, 'Business not found')
  response.locals.organization = organization
  next()
}

const requireAdmin: RequestHandler = (_request, response, next) => {
  if (response.locals.organization.role !== 'admin') {
    throw new http.HttpError(403, 'Only business admins can manage members')
  }
  next()
}

export = { requireUser, requireOrganization, requireAdmin }
