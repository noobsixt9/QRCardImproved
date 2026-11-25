/*
 * English text of the signed-out forms (the `auth` namespace): the frame every form sits in
 * (components/app/auth-layout.jsx), email sign-up (Pages/Register.jsx), log-in and
 * "forgot password" (Pages/Login.jsx) and the password-reset code page
 * (Pages/OTPVerification.jsx). auth.ne.js carries the same keys.
 *
 * Signing in with a mobile number has its own namespace (phone), the username and email
 * rules theirs (identity), the confirmation link its own (confirm).
 */
export default {
  /* the frame */
  "layout.backHome": "Back to Home",
  "layout.home": "QRCard home",
  "layout.toLight": "Switch to light mode",
  "layout.toDark": "Switch to dark mode",
  "layout.step": "Step {current} of {total}",
  "layout.agreeBefore": "By continuing, you agree to our ",
  "layout.agreeTerms": "Terms of Service",
  "layout.agreeAnd": " and ",
  "layout.agreePrivacy": "Privacy Policy",
  "layout.agreeAfter": ".",
  "layout.orEmail": "Or with email",

  /* the sample card on the right */
  "card.yourName": "Your Name",
  "card.yourRole": "Your role goes here",
  "card.sampleRole": "Product Designer",
  "card.code": "Verification Code",
  "card.codeValid": "Valid for 10 minutes",

  /* reCAPTCHA */
  "captcha.before": "Protected by reCAPTCHA. Google’s ",
  "captcha.privacy": "Privacy Policy",
  "captcha.and": " and ",
  "captcha.terms": "Terms of Service",
  "captcha.after": " apply.",
  "captcha.missing": "We could not confirm you are human. Please try again.",
  "captcha.missingCheckbox": "Please check the reCAPTCHA box to verify you are human.",

  /* fields the forms share */
  "field.fullName": "Full Name",
  "field.username": "Username",
  "field.email": "Email Address",
  "field.phone": "Phone Number",
  "field.password": "Password",
  "field.passwordPlaceholder": "At least 8 characters",
  "field.capsLock": "Caps Lock is on.",
  "field.showPassword": "Show password",
  "field.hidePassword": "Hide password",

  /* sign-up */
  "register.title": "Create Account",
  "register.description": "Claim your handle and create your digital visiting card.",
  "register.haveAccount": "Already have an account? ",
  "register.logIn": "Log In",
  "register.stageHeading": "Watch your card take shape.",
  "register.stageBody": "Your card updates live as you type.",
  "register.step.create": "Create your account",
  "register.step.verifyNumber": "Verify your number",
  "register.step.confirmEmail": "Confirm your email",
  "register.step.build": "Build your profile and card",
  "register.error.fullName": "Enter your full name.",
  "register.error.phone": "Enter your phone number.",
  "register.error.phoneInvalid": "Enter a valid phone number.",
  "register.error.password": "Choose a password.",
  "register.error.passwordShort": "Password must be at least 8 characters.",
  "register.error.failed": "Registration failed.",
  "register.error.google": "Google registration failed. Please try again.",
  "register.strength": "Password strength",
  "register.strength.short": "Too short",
  "register.strength.1": "Fair",
  "register.strength.2": "Good",
  "register.strength.3": "Strong",
  "register.strength.4": "Very strong",
  "register.submit": "Create Account",
  "register.submitting": "Creating Account",

  /* log-in */
  "login.title": "Log In",
  "login.description": "Sign in to manage your digital card, QR codes, and contacts.",
  "login.twoStepDescription": "Enter the 6-digit code from your authenticator app, or a recovery code.",
  "login.noAccount": "Don’t have an account? ",
  "login.createAccount": "Create Account",
  "login.stageHeading": "Welcome back.",
  "login.stageBody": "Everything on your card is ready where you left it.",
  "login.emailOrUsername": "Email or Username",
  "login.passwordPlaceholder": "Your password",
  "login.forgot": "Forgot Password?",
  "login.error.email": "Enter your email address or username.",
  "login.error.password": "Enter your password.",
  "login.error.failed": "Login failed.",
  "login.error.google": "Google login failed. Please try again.",
  "login.submit": "Log In",
  "login.submitting": "Logging In",

  /* forgot password */
  "forgot.title": "Forgot Password",
  "forgot.description": "We'll email you a one-time code.",
  "forgot.stageHeading": "Locked out?",
  "forgot.back": "Back to Log In",
  "forgot.error.email": "Enter your email address.",
  "forgot.error.failed": "Failed to send reset OTP.",
  "forgot.submit": "Send Reset Code",
  "forgot.submitting": "Sending Code",

  /* the code page of a password reset */
  "code.title": "Enter Your Code",
  "code.sentTo": "We sent a 6-digit code to {email}.",
  "code.yourEmail": "your email",
  "code.stageHeading": "Check your inbox.",
  "code.stageBody": "The code proves the email is yours, so the card that points to it stays in your hands.",
  "code.label": "One-Time Code",
  "code.resendIn": "Send a new code in {seconds}s",
  "code.resend": "Send a New Code",
  "code.resent": "A new OTP has been sent to your email.",
  "code.error.length": "Please enter the 6-digit OTP.",
  "code.error.failed": "Verification failed",
  "code.error.resend": "Failed to resend OTP",
  "code.verified": "OTP Verified Successfully!",
  "code.submit": "Verify and Continue",
  "code.submitting": "Verifying",

  /* choosing the new password */
  "reset.title": "Reset Password",
  "reset.description": "Choose a strong password for your account.",
  "reset.stageHeading": "Choose a new password.",
  "reset.stageBody": "Make it one you do not use anywhere else.",
  "reset.new": "New Password",
  "reset.confirm": "Confirm Password",
  "reset.confirmPlaceholder": "Type it again",
  "reset.error.short": "Password must be at least 8 characters long.",
  "reset.error.mismatch": "Passwords do not match.",
  "reset.error.failed": "Failed to reset password",
  "reset.done": "Password updated successfully! Redirecting to login...",
  "reset.submit": "Reset Password",
  "reset.submitting": "Updating",

  /* answers from the server, said in the page's language (lib/auth-errors.js) */
  "server.invalidLogin": "Invalid email/username or password",
  "server.deactivated": "Account has been deactivated",
  "server.invalidCode": "Invalid OTP code",
  "server.codeExpired": "OTP has expired. Please request a new one.",
  "server.noPending": "No pending verification found for this email",
  "server.resetExpired": "Invalid or expired reset token",
  "server.captcha": "reCAPTCHA verification failed",
  "server.captchaUnavailable": "reCAPTCHA verification unavailable",
  "server.google": "Invalid Google credential token",
  "server.googleNoEmail": "Google account must have an email address",
  "server.tooMany": "Too many attempts. Please wait 15 minutes and try again.",
  "server.tooManyCodes": "Too many codes requested. Please wait 15 minutes and try again.",
  "server.tooManyWrongCodes": "Too many wrong codes for this email address. Please wait 15 minutes and request a new code.",
  "server.badResponse": "Invalid response from server.",
}
