import {createWalletClient,custom} from 'viem';
import {OrderBuilder,Side,OrderType,SignatureTypeV2,createL1Headers,createL2Headers,orderToJsonV2} from '@polymarket/clob-client-v2';

export function tradingSdk(provider,owner,wallet){
  const signer=createWalletClient({account:owner,transport:custom(provider,{retryCount:0})});
  const builder=new OrderBuilder(signer,137,SignatureTypeV2.POLY_1271,wallet);
  return {
    authenticate:()=>createL1Headers(signer,137,0),
    headers:(creds,method,requestPath,body)=>createL2Headers(signer,creds,{method,requestPath,body}),
    async sell({asset,price,shares,tick},key){
      // Gamma v2 position IDs route to the V3 exchange.
      const order=await builder.buildOrder({positionID:asset,price,size:shares,side:Side.SELL},
        {tickSize:String(tick),negRisk:false},3);
      if(order.tokenId!==asset || order.side!=='SELL' || order.signatureType!==3 ||
         order.maker.toLowerCase()!==wallet || order.signer.toLowerCase()!==wallet ||
         BigInt(order.makerAmount)!==BigInt(Math.round(shares*1e6)) ||
         BigInt(order.takerAmount)!==BigInt(Math.round(price*shares*1e6))) throw Error('Order mismatch');
      return JSON.stringify(orderToJsonV2(order,key,OrderType.GTC));
    }
  };
}
