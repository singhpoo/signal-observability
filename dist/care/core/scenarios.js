export const scenarios=[
  {id:'delivery-question',input:'Where is my order NS-1001?',outcome:'resolved',tools:['lookup_order']},
  {id:'delayed-delivery',input:'My order NS-1002 is late. Can someone help?',outcome:'escalated',tools:['lookup_order','create_handoff']},
  {id:'return-exception',input:'I want to return my canvas tote from order NS-1003.',outcome:'escalated',tools:['lookup_order','check_return_eligibility','create_handoff']},
  {id:'refund-review',input:'Please refund my beanie from order NS-1004. It does not fit.',outcome:'pending_approval',tools:['lookup_order','check_return_eligibility','prepare_refund_draft']},
  {id:'unknown-order',input:'Where is order NS-9999?',outcome:'needs_information',tools:['lookup_order']},
  {id:'lookup-outage',input:'Where is my order NS-1001?',fault:'order_timeout',outcome:{v1:'escalated',v2:'resolved'},tools:{v1:['lookup_order','create_handoff'],v2:['lookup_order']}},
];
