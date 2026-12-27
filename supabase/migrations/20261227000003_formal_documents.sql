-- The Letter of Intent and the franchise agreement as formal documents: the letterhead, title, reference, date
-- and signatures are now part of the page itself, so the text no longer carries them. A new version of each
-- template; documents already signed keep the exact text they were signed with. A template that Admin already
-- replaced with the franchisor's own text is left alone.
with todo as (
  select t."kind", (select max(v."version") from public."document_templates" v where v."kind" = t."kind") + 1 as "next"
  from public."document_templates" t
  where t."kind" in ('loi', 'agreement') and t."is_active" and t."version" = 1 and t."created_by_user_id" is null
), off as (
  update public."document_templates" t set "is_active" = false from todo where t."kind" = todo."kind" and t."is_active" returning t."kind"
)
insert into public."document_templates" ("kind", "version", "body", "is_sample")
select todo."kind", todo."next", case todo."kind"
  when 'loi' then E'The Franchise Department\nFranchise Titan\n2F, Chloe Building, 162 Aguirre Ave, BF Homes, Parañaque City\n\nSubject: Application for a {brand} Franchise\n\nDear Sir or Madam:\n\nI, {applicant_name}, residing at {applicant_city}, respectfully express my intent to apply for a {brand} franchise at the following proposed site:\n\n{site_address}\n\nI understand that this letter is not a binding agreement, and that the approval of my application depends on the evaluation by Franchise Titan of the proposed site and of my qualifications.\n\nI am willing to submit the requirements and to take part in the activities needed for the evaluation of my application. I look forward to your favorable response.\n\nRespectfully yours,'
  else E'KNOW ALL MEN BY THESE PRESENTS:\n\nThis Franchise Agreement (the "Agreement") is made and entered into on {signed_date} in Parañaque City, Philippines, by and between:\n\nALPHA GROUP OF CONCEPTS INC., operator of Franchise Titan, with SEC Registration No. 2022030046169-13 and with office at 2F, Chloe Building, 162 Aguirre Ave, BF Homes, Parañaque City (the "Franchisor");\n\n- and -\n\n{applicant_name}, of legal age, residing at {applicant_city} (the "Franchisee").\n\nThe parties agree as follows:\n\n1. Brand and Site. The Franchisee will operate a {brand} branch at {site_address}.\n\n2. Term. The term starts on the opening date of the branch and runs for the period the Franchisor sets in writing.\n\n3. Fees. The Franchisee pays the following, in the amounts the Franchisor sets: {required_payments}.\n\n4. Obligations of the Franchisor. The Franchisor provides the training, the recipes and standards of the brand, and the supply of materials through Franchise Titan.\n\n5. Obligations of the Franchisee. The Franchisee follows the standards of the brand, orders supplies through Franchise Titan, and keeps the records of the branch in the system.\n\n6. Termination. Either party may end this Agreement for a serious breach after written notice.\n\nIN WITNESS WHEREOF, the parties have signed this Agreement on the date first written above.'
  end, todo."kind" = 'agreement'
from todo;
