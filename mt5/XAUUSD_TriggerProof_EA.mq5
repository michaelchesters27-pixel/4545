//+------------------------------------------------------------------+
//| XAUUSD Trigger-Proof Bot V1 - MT5 Bridge EA                      |
//| Polls Netlify for commands and reports ticks/status back.         |
//| Attach to an XAUUSD chart on a DEMO account first.                |
//+------------------------------------------------------------------+
#property strict
#include <Trade/Trade.mqh>

input string InpSiteUrl       = "https://your-site.netlify.app";
input string InpBridgeToken   = "change-this-token";
input int    InpPollSeconds   = 10;
input int    InpReportSeconds = 10;
input int    InpMagicNumber   = 270528;
input double InpDefaultLot    = 0.01;
input double InpMaxLot        = 0.05;
input bool   InpDryRun        = true;

CTrade trade;
string g_activeTradeId = "";
ulong  g_orderTicket = 0;
ulong  g_positionTicket = 0;
bool   g_triggerReported = false;
datetime g_lastPoll = 0;
datetime g_lastReport = 0;

string TrimSlash(string s){ while(StringLen(s)>0 && StringSubstr(s,StringLen(s)-1)=="/") s=StringSubstr(s,0,StringLen(s)-1); return s; }
string Url(){ return TrimSlash(InpSiteUrl); }

string JsonString(string json, string key)
{
   string pat="\""+key+"\":\"";
   int p=StringFind(json,pat);
   if(p<0) return "";
   p += StringLen(pat);
   int e=StringFind(json,"\"",p);
   if(e<0) return "";
   return StringSubstr(json,p,e-p);
}

double JsonNumber(string json, string key, double fallback=0.0)
{
   string pat="\""+key+"\":";
   int p=StringFind(json,pat);
   if(p<0) return fallback;
   p += StringLen(pat);
   int e=p;
   while(e<StringLen(json))
   {
      string ch=StringSubstr(json,e,1);
      if((ch>="0" && ch<="9") || ch=="." || ch=="-" ) e++; else break;
   }
   string v=StringSubstr(json,p,e-p);
   if(StringLen(v)==0) return fallback;
   return StringToDouble(v);
}

string HttpGet(string path)
{
   string url=Url()+path;
   char data[]; char result[]; string headers;
   ResetLastError();
   int code=WebRequest("GET", url, "Authorization: Bearer "+InpBridgeToken+"\r\n", 10000, data, result, headers);
   if(code<0){ Print("WebRequest GET failed. Error ", GetLastError(), " URL ", url); return ""; }
   string body=CharArrayToString(result,0,-1,CP_UTF8);
   if(code<200 || code>=300) Print("GET ",url," HTTP ",code," body: ",body);
   return body;
}

string HttpPost(string path, string body)
{
   string url=Url()+path;
   char data[]; StringToCharArray(body,data,0,WHOLE_ARRAY,CP_UTF8);
   char result[]; string headers;
   string reqHeaders="Content-Type: application/json\r\nAuthorization: Bearer "+InpBridgeToken+"\r\n";
   ResetLastError();
   int code=WebRequest("POST", url, reqHeaders, 10000, data, result, headers);
   if(code<0){ Print("WebRequest POST failed. Error ", GetLastError(), " URL ", url); return ""; }
   string res=CharArrayToString(result,0,-1,CP_UTF8);
   if(code<200 || code>=300) Print("POST ",url," HTTP ",code," body: ",res);
   return res;
}

void Ack(string commandId, string status, string tradeId, string message, ulong ticket=0)
{
   string body="{\"command_id\":\""+commandId+"\",\"status\":\""+status+"\",\"trade_id\":\""+tradeId+"\",\"message\":\""+message+"\",\"order_ticket\":"+(string)ticket+"}";
   HttpPost("/api/mt5-ack?token="+InpBridgeToken, body);
}

void Report(string eventType, string tradeId, string result="", string closeReason="")
{
   MqlTick tick; SymbolInfoTick(_Symbol,tick);
   string body="{\"event_type\":\""+eventType+"\",\"trade_id\":\""+tradeId+"\",\"symbol\":\""+_Symbol+"\",\"bid\":"+DoubleToString(tick.bid,_Digits)+",\"ask\":"+DoubleToString(tick.ask,_Digits)+",\"price\":"+DoubleToString(tick.last>0?tick.last:tick.bid,_Digits)+",\"order_ticket\":"+(string)g_orderTicket+",\"position_ticket\":"+(string)g_positionTicket+",\"result\":\""+result+"\",\"close_reason\":\""+closeReason+"\"}";
   HttpPost("/api/mt5-report?token="+InpBridgeToken, body);
}

bool PlacePending(string cmd)
{
   string commandId=JsonString(cmd,"id");
   string tradeId=JsonString(cmd,"trade_id");
   string direction=JsonString(cmd,"direction");
   double entry=JsonNumber(cmd,"entry",0);
   double sl=JsonNumber(cmd,"sl",0);
   double tp=JsonNumber(cmd,"tp",0);
   double lot=JsonNumber(cmd,"lot_size",InpDefaultLot);
   if(lot<=0) lot=InpDefaultLot;
   if(lot>InpMaxLot) lot=InpMaxLot;
   if(entry<=0 || sl<=0 || tp<=0 || tradeId=="")
   {
      Ack(commandId,"FAILED",tradeId,"Missing entry/sl/tp/trade_id",0);
      return false;
   }

   trade.SetExpertMagicNumber(InpMagicNumber);
   bool ok=false;
   if(InpDryRun)
   {
      Print("DRY RUN PLACE ",direction," ",lot," entry ",entry," SL ",sl," TP ",tp," trade ",tradeId);
      g_activeTradeId=tradeId; g_orderTicket=0; g_triggerReported=false;
      Ack(commandId,"ACKED",tradeId,"Dry run accepted",0);
      Report("ORDER_PLACED",tradeId);
      return true;
   }

   if(direction=="BUY") ok=trade.BuyStop(lot,entry,_Symbol,sl,tp,ORDER_TIME_GTC,0,"TPV1 "+tradeId);
   if(direction=="SELL") ok=trade.SellStop(lot,entry,_Symbol,sl,tp,ORDER_TIME_GTC,0,"TPV1 "+tradeId);
   if(ok)
   {
      g_orderTicket=trade.ResultOrder();
      g_activeTradeId=tradeId; g_triggerReported=false;
      Ack(commandId,"ACKED",tradeId,"Pending order placed",g_orderTicket);
      Report("ORDER_PLACED",tradeId);
   }
   else
   {
      Ack(commandId,"FAILED",tradeId,"OrderSend failed: "+trade.ResultRetcodeDescription(),0);
   }
   return ok;
}

bool ModifyStop(string cmd)
{
   string commandId=JsonString(cmd,"id");
   string tradeId=JsonString(cmd,"trade_id");
   double newSL=JsonNumber(cmd,"new_sl",0);
   if(newSL<=0){ Ack(commandId,"FAILED",tradeId,"new_sl missing",0); return false; }
   if(InpDryRun){ Ack(commandId,"ACKED",tradeId,"Dry run modify SL accepted",0); return true; }
   bool ok=false;
   if(PositionSelect(_Symbol))
   {
      double tp=PositionGetDouble(POSITION_TP);
      ok=trade.PositionModify(_Symbol,newSL,tp);
   }
   if(ok) Ack(commandId,"ACKED",tradeId,"Stop modified",g_positionTicket);
   else Ack(commandId,"FAILED",tradeId,"Stop modify failed",g_positionTicket);
   return ok;
}

bool CloseTrade(string cmd)
{
   string commandId=JsonString(cmd,"id");
   string tradeId=JsonString(cmd,"trade_id");
   if(InpDryRun){ Ack(commandId,"ACKED",tradeId,"Dry run close accepted",0); Report("POSITION_CLOSED",tradeId,"MANUAL_OR_WEAK_CLOSE","dry_run_close"); return true; }
   bool ok=false;
   if(PositionSelect(_Symbol)) ok=trade.PositionClose(_Symbol);
   if(ok){ Ack(commandId,"ACKED",tradeId,"Position closed",g_positionTicket); Report("POSITION_CLOSED",tradeId,"MANUAL_OR_WEAK_CLOSE","close_command"); }
   else Ack(commandId,"FAILED",tradeId,"Close failed",g_positionTicket);
   return ok;
}

bool CancelOrder(string cmd)
{
   string commandId=JsonString(cmd,"id");
   string tradeId=JsonString(cmd,"trade_id");
   if(InpDryRun){ Ack(commandId,"ACKED",tradeId,"Dry run cancel accepted",0); return true; }
   bool ok=true;
   if(g_orderTicket>0) ok=trade.OrderDelete(g_orderTicket);
   if(ok) Ack(commandId,"ACKED",tradeId,"Order cancelled",g_orderTicket);
   else Ack(commandId,"FAILED",tradeId,"Cancel failed",g_orderTicket);
   return ok;
}

void HandleCommand(string json)
{
   if(StringFind(json,"\"command_type\":\"PLACE_PENDING\"")>=0) { PlacePending(json); return; }
   if(StringFind(json,"\"command_type\":\"MODIFY_SL\"")>=0) { ModifyStop(json); return; }
   if(StringFind(json,"\"command_type\":\"CLOSE_TRADE\"")>=0) { CloseTrade(json); return; }
   if(StringFind(json,"\"command_type\":\"CANCEL_ORDER\"")>=0) { CancelOrder(json); return; }
}

void PollCommands()
{
   string res=HttpGet("/api/mt5-poll?token="+InpBridgeToken+"&limit=1");
   if(StringLen(res)==0) return;
   if(StringFind(res,"\"commands\":[]")>=0) return;
   if(StringFind(res,"\"command_type\"")>=0) HandleCommand(res);
}

void ReportTick()
{
   if(g_activeTradeId=="") return;
   if(!g_triggerReported && !InpDryRun && PositionSelect(_Symbol))
   {
      g_positionTicket=(ulong)PositionGetInteger(POSITION_TICKET);
      g_triggerReported=true;
      Report("ORDER_TRIGGERED",g_activeTradeId);
   }
   Report("TICK",g_activeTradeId);
}

int OnInit()
{
   trade.SetExpertMagicNumber(InpMagicNumber);
   EventSetTimer(1);
   Print("XAUUSD Trigger-Proof EA started. DryRun=",InpDryRun," Site=",InpSiteUrl);
   return INIT_SUCCEEDED;
}

void OnDeinit(const int reason)
{
   EventKillTimer();
}

void OnTimer()
{
   datetime now=TimeCurrent();
   if(now-g_lastPoll>=InpPollSeconds){ g_lastPoll=now; PollCommands(); }
   if(now-g_lastReport>=InpReportSeconds){ g_lastReport=now; ReportTick(); }
}
