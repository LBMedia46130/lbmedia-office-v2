import { officeUser } from "@/lib/office-sales-user";
import { supabaseAdmin } from "@/lib/supabase-admin";

export async function GET(_request: Request, context: {params:Promise<{id:string}>}) {
  if (!(await officeUser())) return Response.json({}, {status:403});
  const {id} = await context.params;
  const {data,error} = await supabaseAdmin.from("commercial_email_tests")
    .select("created_at,test_recipient,status,subject,test_type,reversed_at")
    .eq("prospection_id",id).order("ordinal",{ascending:false}).limit(30);
  if (error) return Response.json({}, {status:503});
  return Response.json(data,{headers:{"Cache-Control":"no-store"}});
}
