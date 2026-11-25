import { Navigate, useLocation } from "react-router-dom"

/**
 * /contact is no longer a page of its own: the contact form is a section of the landing
 * page. This keeps every existing link working (the footer of other pages, the legal pages,
 * the plan card, pricing buttons set to /contact?topic=teams) by sending them to that
 * section with the topic kept.
 */
const Contact = () => {
  const { search } = useLocation()
  return <Navigate to={{ pathname: "/", search, hash: "#contact" }} replace />
}

export default Contact
