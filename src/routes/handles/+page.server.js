import {users} from "../../schema"
import {USER_ID,ZOHO_AUTH,GOOGLE_PWD,GOOGLE_USER_ID} from "$env/static/private"
import nodemailer from "nodemailer"
import { resolveMx } from "node:dns/promises"
import { createHmac, timingSafeEqual } from "node:crypto"

const TOKEN_MAX_AGE_MS = 60 * 60 * 1000; // 1 hour

function signFormToken(ts = Date.now()) {
  const tsStr = String(ts);
  const sig = createHmac('sha256', GOOGLE_PWD).update(tsStr).digest('hex');
  return `${tsStr}.${sig}`;
}

function verifyFormToken(token) {
  if (!token || typeof token !== 'string') return 'invalid';
  const parts = token.split('.');
  if (parts.length !== 2) return 'invalid';
  const [tsStr, sig] = parts;
  const ts = Number(tsStr);
  if (!Number.isInteger(ts) || !sig) return 'invalid';

  const expected = createHmac('sha256', GOOGLE_PWD).update(tsStr).digest('hex');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return 'invalid';
  }

  const age = Date.now() - ts;
  if (age < 0 || age > TOKEN_MAX_AGE_MS) {
    return 'expired';
  }
  return 'valid';
}

async function hasValidEmailDomain(email) {
  const domain = email.split('@')[1];
  if (!domain) return false;
  try {
    const records = await resolveMx(domain);
    return Array.isArray(records) && records.length > 0;
  } catch (err) {
    if (err?.code === 'ENOTFOUND' || err?.code === 'ENODATA') {
      return false;
    }
    // Don't block legitimate users on transient DNS lookup errors
    return true;
  }
}
/** @type {import('./$types').PageServerLoad} */
export function load() {
  return {
    formToken: signFormToken()
  };
}

/** @type {import('./$types').Actions} */
export const actions = {
    default: async ({locals,request}) => {
      const data = await request.formData();
      const website = String(data.get('website') ?? '').trim();
      const formToken = String(data.get('formToken') ?? '').trim();
      const jsCheck = String(data.get('jsCheck') ?? '').trim();

      // Silently drop bot submissions (honeypot filled/omitted, non-JS scraper, or missing/forged token)
      const tokenStatus = verifyFormToken(formToken);
      if (!data.has('website') || website || jsCheck !== '1' || tokenStatus === 'invalid') {
        return { success: true };
      }
      const name = String(data.get('name') ?? '').trim();
      const email = String(data.get('email') ?? '').trim();
      const content = String(data.get('content') ?? '').trim();

      if (tokenStatus === 'expired') {
        return { fail: true, error: 'Form expired. Please try submitting again.', name, email, content };
      }

      if (!name || !content || name.length > 100 || content.length > 5000) {
        return { fail: true, error: 'Please fill in your name and message.', name, email, content };
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!email || email.length > 254 || !emailRegex.test(email) || !(await hasValidEmailDomain(email))) {
        return { fail: true, error: 'Please enter a valid email address.', name, email, content };
      }

      const {db} = locals;
      try{
        await db.insert(users).values({name,email,content})
        let configOption = {
          host: "smtp.gmail.com",
          port: 587,
          auth:{
            user:GOOGLE_USER_ID,
            pass:GOOGLE_PWD
          }      
        }
        let transporter = nodemailer.createTransport(configOption)
        let message = {
          from:'chidam <chidam3work@gmail.com>',
          to:'chidam3work@gmail.com, chidam3chain@gmail.com',
          replyTo:email,
          subject:`New message from ${name} (chidam.xyz)`,
          text:`Name: ${name}\nEmail: ${email}\n\nMessage:\n${content}`
        }
        await transporter.sendMail(message)
      }catch(error){
        return { fail: true, name, email, content }
      }
      return { success: true };
    }
  };