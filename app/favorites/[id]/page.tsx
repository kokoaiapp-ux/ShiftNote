import { redirect } from "next/navigation";
export default async function SavedDocumentationRedirect({params}:{params:Promise<{id:string}>}){const {id}=await params;redirect("/history/"+encodeURIComponent(id));}
