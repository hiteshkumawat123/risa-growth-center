"""Generate seed SQL from the workbook. Usage: python3 -I gen_seed.py <xlsx> <outdir>"""
import sys, math, pandas as pd, json, os
xl, out = sys.argv[1], sys.argv[2]
x = pd.read_excel(xl, sheet_name=None)

def lit(v):
    if v is None or (isinstance(v, float) and math.isnan(v)) or v is pd.NaT: return 'null'
    if isinstance(v, pd.Timestamp): return "'" + v.strftime('%Y-%m-%d %H:%M:%S') + "+05:30'"
    if isinstance(v, (bool,)) or str(type(v)).endswith("bool_'>"): return 'true' if v else 'false'
    if isinstance(v, (int, float)) or 'int' in str(type(v)) or 'float' in str(type(v)): return str(v)
    return "'" + str(v).replace("'", "''") + "'"

def inserts(table, df, cols=None, chunk=400):
    cols = cols or list(df.columns)
    rows = [ '(' + ','.join(lit(r[c]) for c in cols) + ')' for _, r in df.iterrows()]
    stm = []
    for i in range(0, len(rows), chunk):
        stm.append(f"insert into growth.{table} ({','.join(cols)}) values\n" + ',\n'.join(rows[i:i+chunk]) + ';')
    return '\n'.join(stm)

S = {}
S['event'] = inserts('seed_event', x['Event'])
S['targets'] = inserts('seed_targets', x['Targets'].sort_values('effective_at'))
S['brands'] = inserts('seed_brands', x['Brands'])
S['contacts'] = inserts('seed_sponsor_contacts', x['Sponsor contacts'])
S['campaigns'] = inserts('seed_sponsor_campaigns', x['Sponsor campaigns'])
S['interactions'] = inserts('seed_sponsor_interactions', x['Sponsor interactions'])
S['qual'] = inserts('seed_brand_qualification', x['Brand qualification'].sort_values(['effective_at','history_id']))
S['opps'] = inserts('seed_partner_opportunities', x['Partner opportunities'])
H = x['Opportunity history'].sort_values(['effective_at','history_id']).copy()
H['via'] = 'seed'
S['opp_history'] = inserts('seed_opportunity_history', H)
S['activations'] = inserts('seed_sponsor_activations', x['Sponsor activations'])

# ---------------- app seed rows (not in the dataset; every row labelled)
team = [('T01','Riya Kapoor'),('T02','Kabir Shah'),('T03','Meera Iyer'),('T05','Nisha Rao')]
app = ["insert into growth.seed_team(owner_id, owner_name, role) values " + ','.join(f"('{a}','{b}',null)" for a,b in team) + ';']

camp = x['Sponsor campaigns'].set_index('sponsor_campaign_id')
# 2025: budgets / spend are SIMULATED (dataset has no cost data)
sim = {'SC01':(50000,45000,'cold'),'SC02':(10000,8000,'warm'),'SC03':(35000,30000,'cold'),
       'SC04':(15000,12000,'inbound'),'SC05':(30000,25000,'warm'),'SC06':(12000,10000,'cold')}
rows=[]
for cid,(b,s,cls) in sim.items():
    c = camp.loc[cid]
    rows.append(f"('{cid}',{lit(c.campaign_name)},'{c.channel}',2025,null,'{cls}','A','completed','{c.owner_id}',{lit(c.owner_name)},{b},{s},null,null,null,null,null,'2025-01-20','2025-04-10','Budget and spend are simulated: the dataset has no cost data.','simulated')")
# 2026: strategies from the deck (slide 2/3). Budgets are the deck's plan values -> assumption
new = [
 ('N01','S1 Co-created custom IP','partnership','S1','new','A','active','T01','Riya Kapoor',80000,0,10,10,'IP term sheets at ₹2L',4,None,'Deck S1. Hold 3-4 term sheets by Wk 6; scale ≥5; stop at 0.'),
 ('N02','S2 Campus route "Golden Mile" slots','local_sales','S2','new','B','active','T05','Nisha Rao',60000,0,40,24,'Route slots booked and paid (of 40)',13,None,'Deck S2. Hold 8-13 paid by Wk 3; scale ≥14; stop <4 by Wk 5.'),
 ('N03','S3 Arena + pouring-rights slots','local_sales','S3','new','B','active','T05','Nisha Rao',30000,0,6,4,'Arena slots booked (of 6)',4,None,'Deck S3. Hold 3-5 by Wk 4; scale 6 of 6; stop at 0 by Wk 5.'),
 ('N04','S4 Concert-only sponsors','partnership','S4','new','A','planned','T03','Meera Iyer',30000,0,5,3,'Concert MoUs signed',1,None,'Deck S4. Pilot: ≥1 MoU by Wk 7, else fold into S1.'),
 ('N05','Renewals + inbound run-rate','renewal','RR','warm','A','active','T02','Kabir Shah',0,0,20,14,'2025 payers renewed',14,None,'Run-rate, not a strategy: 14 deals at the 2025 average ₹1.0L.'),
 ('N06','S5 VIP retention lounge','partnership','S5','new','A','stopped',None,None,0,0,0,0,'Build cost committed',0,None,'Deck S5: rejected. Needs ~₹3.5L build cost before any cash arrives.'),
]
for r in new:
    cid,name,ch,code,cls,track,st,oid,on,b,s,tm,td,kn,kt,ka,notes = r
    rows.append(f"('{cid}',{lit(name)},'{ch}',2026,'{code}','{cls}','{track}','{st}',{lit(oid)},{lit(on)},{b},{s},{tm},{td},{lit(kn)},{kt},null,null,null,{lit(notes)},'assumption')")
app.append("insert into growth.seed_campaigns_ext(campaign_id,campaign_name,channel,season,strategy_code,channel_class,track,status,owner_id,owner_name,budget_inr,spend_inr,target_meetings,target_deals,kpi_name,kpi_target,kpi_actual,start_date,end_date,notes,data_origin) values\n" + ',\n'.join(rows) + ';')

A = [ # key, label, value, unit, min, max, step, basis, sensitivity, decisions
 ('X','Fest budget X',70,'₹L',30,100,1,'Its 30% floor (₹21.0L) is above all of 2025 signed sponsorship (₹20.0L), so repeating 2025 fails the floor.','Sets the floor F and participant fees P','Budget step-down; floor'),
 ('K','Committed costs K',26,'₹L',10,50,0.5,'Venue, police, security, power, food, stage, permits. No cost data in dataset.','Budget can never drop below K','Minimum fest size'),
 ('vendor_credit','Vendor credit share of X',0.50,'share',0.2,0.7,0.05,'Vendors bill on credit, settled from fest-day + receivables.','Lower credit raises pre-fest cash need','Liquidity'),
 ('P_share','Participant fees share of X (P)',0.20,'share',0.05,0.4,0.01,'Registrations and stall rent come early.','P enters both caps directly','Liquidity, solvency'),
 ('F_share','Sponsor cash floor share of X (F)',0.30,'share',0.1,0.5,0.01,'Sponsors fill the rest of pre-fest cash: 100% − 50% − 20%.','Raises / lowers the bar for S_pre','Floor by T-14'),
 ('D','Fest-day inflow share D',0.10,'share',0,0.3,0.01,'Tickets + food commission on the day.','Solvency divisor 1 − D','Solvency cap'),
 ('b','Bad debt after the fest b',0.10,'share',0,0.4,0.01,'No leverage after the fest (1 of 25 confirmations withdrew in 2025).','Haircut on post-fest receivables','Solvency cap'),
 ('c_A','Track A pre-fest share c_A',0.40,'share',0.1,1,0.05,'Brands set terms: 17.5% upfront + ~27% before the fest.','Biggest single driver of S_pre','S1, S4, renewals'),
 ('c_B','Track B pre-fest share c_B',0.90,'share',0.5,1,0.05,'Pay-to-book local slots; 10% slip.','Track B cash per slot','S2, S3'),
 ('slot_cap','Local slot capacity value',18.5,'₹L',0,40,0.5,'15 titles × ₹0.5L + 6 arena × ₹1.0L + 25 partners × ₹0.2L (46 slots).','Upper bound on Track B','S2, S3 pricing'),
 ('V_A','Track A signed value (base)',40,'₹L',0,100,0.5,'2.0× 2025 signed; deals ≤ ₹2.0L.','Scenario driver','Scenario'),
 ('V_A_worst','Track A signed value (worst)',8.2,'₹L',0,100,0.1,"2025's final 30 days: 8 cash deals, ₹8.2L (SOURCED anchor).",'Scenario driver','Scenario'),
 ('V_A_best','Track A signed value (stretch)',62,'₹L',0,150,0.5,'3.1× 2025: 84 brands vs 44 (supply-led).','Scenario driver','Scenario'),
 ('fill','Slot fill (base)',0.60,'share',0,1,0.05,'Mid case for a 12-week local sales push.','Scenario driver','Scenario'),
 ('fill_worst','Slot fill (worst)',0.30,'share',0,1,0.05,'Late start lowers fill.','Scenario driver','Scenario'),
 ('fill_best','Slot fill (stretch)',0.90,'share',0,1,0.05,'Slots nearly sold out.','Scenario driver','Scenario'),
 ('T30_checkpoint','Cleared cash needed at T-30',12,'₹L',0,30,0.5,'46% of ₹26.0L; in 2025, 16 of 25 confirmations (64%) were in by T-30 and cash trails signing.','Triggers budget step-down','Budget step-down'),
 ('tier_60_at','Step-down: ₹60L tier if T-30 cash ≥',9,'₹L',0,30,0.5,'Judgement: cut LED wall, 2nd headliner.','Budget tiers','Budget step-down'),
 ('tier_45_at','Step-down: ₹45L tier if T-30 cash ≥',6,'₹L',0,30,0.5,'Judgement: cheaper artist tier, fewer ads.','Budget tiers','Budget step-down'),
 ('tier_core','Core-fest budget below ₹45L tier',30.2,'₹L',10,70,0.1,'Worst-case solvency cap.','Budget tiers','Budget step-down'),
]
vals = ',\n'.join("(" + ','.join(lit(v) for v in a) + ")" for a in A)
app.append("insert into growth.seed_assumptions(key,label,value,unit,min_value,max_value,step,basis,sensitivity,decisions_affected) values\n" + vals + ';')

R = [ # rule_id, scope_type, scope_id, metric, label, unit, min_n, scale_at, hold_at, stop_below, check_by, a_scale, a_hold, a_change, a_stop
]
for cid in ['SC01','SC02','SC03','SC04','SC05','SC06']:
    R.append((f'R_{cid}_MPA','campaign',cid,'meetings_per_attempt','Meetings held per attempt','ratio',10,0.50,0.15,0.05,'Weekly',
      'Move more attempts / owner time here','Keep running at current volume','Change the message or audience; review in 1 week','Stop the channel; move the owner to warm intros'))
    R.append((f'R_{cid}_WIN','campaign',cid,'win_rate','Opportunities that ended confirmed','ratio',5,0.60,0.30,0.05,'Weekly',
      'Add proposal capacity','Hold','Tighten qualification before proposals','Stop opening opps from this channel; close out stale deals'))
R += [
 ('R_S1','strategy','N01','kpi_actual','IP term sheets at ₹2L','count',0,5,3,1,'Week 6','Add a second IP format','Plan','Cut build cost to ≤25% of deal','Move effort to renewals'),
 ('R_S2','strategy','N02','kpi_actual','Route slots booked and paid (of 40)','count',0,14,8,4,'Week 3 (stop check Wk 5)','Raise route price 20%','Plan','Bundle title + shop-front','Step-down check'),
 ('R_S3','strategy','N03','kpi_actual','Arena slots booked (of 6)','count',0,6,3,1,'Week 4 (stop check Wk 5)','Raise next arena price 20%','Plan','Split into 2 half-slots','Offer slots to S2 buyers'),
 ('R_S4','strategy','N04','kpi_actual','Concert MoUs signed','count',0,2,1,1,'Week 7','Pitch a 2nd stage moment','Plan','Verbal only: lower to ₹1.5L','Fold into S1'),
 ('R_BUDGET','budget','X','cleared_cash_t30_lakh','Cleared sponsor cash at T-30','₹L',0,18.3,12,6,'T-30 (Monday after)','Release stretch extras','Full plan','Apply step-down rule (₹60L / ₹45L tier)','Run the ₹30.2L core fest'),
]
vals = ',\n'.join("(" + ','.join(lit(v) for v in r) + ")" for r in R)
app.append("insert into growth.seed_decision_rules(rule_id,scope_type,scope_id,metric,metric_label,unit,min_n,scale_at,hold_at,stop_below,check_by,action_scale,action_hold,action_change,action_stop) values\n" + vals + ';')

# simulated payment schedule for final-confirmed CASH deals (Track A: 40% pre-fest, 60% after). Nothing marked received.
Hd = H.drop_duplicates('history_id')
last = Hd.sort_values(['effective_at','history_id']).groupby('opportunity_id').tail(1)
O = x['Partner opportunities'].set_index('opportunity_id')
conf = last[last.stage=='partner_confirmed']
first = Hd[Hd.stage=='partner_confirmed'].groupby('opportunity_id').effective_at.min()
prow=[]; pid=0
for _, r in conf.iterrows():
    if O.loc[r.opportunity_id].support_type != 'cash': continue
    v = float(r.confirmed_value_inr)
    d1 = (first[r.opportunity_id] + pd.Timedelta(days=7)).date()
    pid+=1; prow.append(f"({pid},'{r.opportunity_id}',1,{round(v*0.4)},'{d1}',null,null,'simulated','Simulated tranche: 40% before the fest (c_A). Not a bank receipt.')")
    pid+=1; prow.append(f"({pid},'{r.opportunity_id}',2,{round(v*0.6)},'2025-05-12',null,null,'simulated','Simulated tranche: 60% after the fest. Not a bank receipt.')")
app.append("insert into growth.seed_payments(payment_id,opportunity_id,tranche,amount_due,due_date,amount_received,received_at,data_origin,note) values\n" + ',\n'.join(prow) + ';')

tasks = [
 ("Get 2025 bank receipts from finance","Dataset has no receipts; log them in Payments so cash collected becomes measurable.",None,None,None,'T02','2025-04-25','todo','high'),
 ("Draft 2026 Golden Mile price card","15 titles at ₹0.5L, 25 shop-fronts at ₹0.2L.", 'N02',None,None,'T05','2025-04-30','doing','high'),
 ("List 20 renewal targets from 2025 payers","Start the renewal-lock outreach.", 'N05',None,None,'T02','2025-05-05','todo','medium'),
]
trow=[]
for i,t in enumerate(tasks,1):
    title,desc,cid,oid,bid,own,due,st,pr = t
    on = dict(team)[own]
    trow.append(f"({i},{lit(title)},{lit(desc)},{lit(cid)},{lit(oid)},{lit(bid)},'{own}','{on}','{due}','{st}','{pr}','seed',null,'simulated','seed',now(),now())")
app.append("insert into growth.seed_tasks(task_id,title,description,campaign_id,opportunity_id,brand_id,owner_id,owner_name,due_date,status,priority,source,approved_by,data_origin,created_by,created_at,updated_at) values\n" + ',\n'.join(trow) + ';')
app.append("insert into growth.settings(id) values (1) on conflict do nothing;")
S['app'] = '\n'.join(app)

os.makedirs(out, exist_ok=True)
for k,v in S.items():
    open(os.path.join(out, f'seed_{k}.sql'),'w').write(v)
    print(k, len(v))
