/** Fictional orders; these tools never access customer systems or move money. */
export const RETURN_WINDOW_DAYS=30;
export const orders=Object.freeze({
  'NS-1001':{id:'NS-1001',item:'Trail daypack',status:'in_transit',eta:'within 2 business days',daysSinceDelivery:null,amount:79},
  'NS-1002':{id:'NS-1002',item:'Travel mug',status:'delayed',eta:'carrier update pending',daysSinceDelivery:null,amount:24},
  'NS-1003':{id:'NS-1003',item:'Canvas tote',status:'delivered',eta:null,daysSinceDelivery:45,amount:38},
  'NS-1004':{id:'NS-1004',item:'Merino beanie',status:'delivered',eta:null,daysSinceDelivery:8,amount:32},
});
export function findOrder(id){return orders[id.toUpperCase()]||null;}
export function returnEligibility(orderId){
  const order=findOrder(orderId);
  if(!order)return {found:false,eligible:false,reason:'Order not found. Ask the customer to check the order number.'};
  const eligible=order.status==='delivered'&&order.daysSinceDelivery<=RETURN_WINDOW_DAYS;
  return {found:true,eligible,windowDays:RETURN_WINDOW_DAYS,daysSinceDelivery:order.daysSinceDelivery,reason:eligible?'Inside the 30-day return window.':'Outside the standard return window or not delivered; a human can review exceptions.'};
}
export function refundDraft(orderId,reason){
  const eligibility=returnEligibility(orderId),order=findOrder(orderId);
  if(!eligibility.eligible)return {created:false,requiresApproval:true,reason:eligibility.reason};
  return {created:true,draftId:`DRAFT-${order.id}`,orderId:order.id,amount:order.amount,currency:'USD',reason,requiresApproval:true,moneyMoved:false};
}
