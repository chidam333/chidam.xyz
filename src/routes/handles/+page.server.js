import {users} from "../../schema"
import {USER_ID,ZOHO_AUTH,GOOGLE_PWD,GOOGLE_USER_ID} from "$env/static/private"
import nodemailer from "nodemailer"
import { resolveMx } from "node:dns/promises"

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
/** @type {import('./$types').Actions} */
/** @type {import('./$types').PageLoad} */
export const actions = {
    default: async ({locals,request}) => {
      const data = await request.formData();
      const website = String(data.get('website') ?? '').trim();

      // Silently drop bot submissions that fill the hidden honeypot field
      if (website) {
        return { success: true };
      }

      const name = String(data.get('name') ?? '').trim();
      const email = String(data.get('email') ?? '').trim();
      const content = String(data.get('content') ?? '').trim();

      if (!name || !content || name.length > 100 || content.length > 5000) {
        return { fail: true, error: 'Please fill in your name and message.' };
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!email || email.length > 254 || !emailRegex.test(email) || !(await hasValidEmailDomain(email))) {
        return { fail: true, error: 'Please enter a valid email address.' };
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
        return {fail:true}
      }
      return { success: true };
    }
  };