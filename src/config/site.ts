const publicOrigin = process.env.APP_ORIGIN
const publicUrl = publicOrigin ? new URL(publicOrigin) : null

if (publicUrl && (publicUrl.protocol !== 'https:' || publicUrl.origin !== publicOrigin)) {
  throw new Error('APP_ORIGIN must be an HTTPS origin without a path or trailing slash')
}

export = publicUrl
