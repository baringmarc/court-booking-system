/**
 * Says an emailed invite or access link was already used or has expired, and how to get a new one (T53.1, T53.2). One
 * wording for the accept page, the admin log in and a draft venue's staff sign-in form.
 */
export function ExpiredLinkAlert() {
  return (
    <p className="form-error" role="alert">
      This link was already used or has expired. Reply to the email we sent you and we'll send a new one.
    </p>
  )
}
