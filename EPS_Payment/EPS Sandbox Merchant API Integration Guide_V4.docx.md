# EPS Merchant APl Integration Guide

Version 0.4

January, 2024

www.eps.com.bd

info@eps.com.bd

## API Information (Application)

## Mechanism for Hash:

Step 1: Encode Hash Key using UTF8.

Step 2: Create HMACSHA512 using encoded data.

Step 3: Compute Hash using created hmac and UserID or Other Key

Step 4: Return Base64 string of Hash

Transaction Type ID:
<table><tr><td rowspan=1 colspan=1>TransectionTypeId</td><td rowspan=1 colspan=1>TransectionType</td></tr><tr><td rowspan=1 colspan=1>1</td><td rowspan=1 colspan=1>Web</td></tr><tr><td rowspan=1 colspan=1>2</td><td rowspan=1 colspan=1>Android Devices</td></tr><tr><td rowspan=1 colspan=1>3</td><td rowspan=1 colspan=1>IOS Devices</td></tr></table>

## API No. 01

Name: EPS Payment Gateway GetToken

## HTTP Method: POST

Request Parameters:
<table><tr><td rowspan=1 colspan=1>Parameter Id</td><td rowspan=1 colspan=1>Parameter Name</td><td rowspan=1 colspan=1>Mandatory/Optional</td></tr><tr><td rowspan=1 colspan=1>—</td><td rowspan=1 colspan=1>userName</td><td rowspan=1 colspan=1>M</td></tr><tr><td rowspan=1 colspan=1>2</td><td rowspan=1 colspan=1>password</td><td rowspan=1 colspan=1>M</td></tr></table>

Parameter for Hash Creation:
<table><tr><td>Parameter Id</td><td>Parameter Name</td></tr><tr><td>userName</td><td></td></tr></table>

## API Endpoint:

https://sandboxpgapi.eps.com.bd/v1/Auth/GetToken

## Header:

Parameter in header:
<table><tr><td>Parameter Id</td><td>Parameter Name</td></tr><tr><td></td><td>x-hash</td></tr></table>

Here using ‘username’ and Hash Key: SFNLQHJlY2lwZXdhbGEjYTc3Zi1mOTQ5NWZhY2M2ZTZuZXQ= We make a x-hash and pass in the header section

Here x-hashkey is

BKXUD5z0NQgPDQMcZuPL2dSUwo5oSdvBpzz2xbkxikB7KfYV0kZIF8sW6udvSqOTZNUJ5VHnMTSJP3oxDA BpJQ==

## Body:

"userName": "your user name " "password": "your password"

## Response:

{

"token":

"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJodHRwOi8vc2NoZW1hcy54bWxzb2FwLm9yZy93cy8yMDA1LzA 1L2lkZW50aXR5L2NsYWltcy9uYW1laWRlbnRpZmllciI6IjNmYjc4M2NiLWU3MzYtNDk4NC04YzliLWRjYjI5 MDYxMDAzZCIsImh0dHA6Ly9zY2hlbWFzLnhtbHNvYXAub3JnL3dzLzIwMDUvMDUvaWRlbnRpdHkvY2xha W1zL25hbWUiOiJkdF9tZXJjaGFudEBlcHMuY29tLmJkIiwiaHR0cDovL3NjaGVtYXMueG1sc29hcC5vcmcvd3Mv MjAwNS8wNS9pZGVudGl0eS9jbGFpbXMvZ2l2ZW5uYW1lIjoiRGV2IFRlc3QgTWVyY2hhbnQiLCJodHRwOi8v c2NoZW1hcy54bWxzb2FwLm9yZy93cy8yMDA1LzA1L2lkZW50aXR5L2NsYWltcy9lbWFpbGFkZHJlc3MiOiJkd F9tZXJjaGFudEBlcHMuY29tLmJkIiwiaHR0cDovL3NjaGVtYXMubWljcm9zb2Z0LmNvbS93cy8yMDA4LzA2L2l kZW50aXR5L2NsYWltcy9yb2xlIjoiU3lzdGVtTWVyY2hhbnQiLCJleHAiOjE3MTE4ODA4NDMsImlzcyI6Inh5ei5j b20iLCJhdWQiOiJ4eXouY29tIn0.ZWnfVWSisNlBDhCGPgN2BzfJb\_jvk7lQaAF1NsdKz2k",

"expireDate": "2024-03-31T16:27:23.3751441",

"errorMessage": null,

"errorCode": null

}

## API No. 02

Name: EPS Payment Gateway Initialize Payment

## HTTP Method: POST

Request Parameters:
<table><tr><td colspan="1" rowspan="1">Parameter Id</td><td colspan="1" rowspan="1">Parameter Name</td><td colspan="1" rowspan="1">Mandatory/Optional</td><td colspan="1" rowspan="1">Default Value</td><td colspan="1" rowspan="1">Remarks</td></tr><tr><td colspan="1" rowspan="1">1</td><td colspan="1" rowspan="1">merchantIld</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1">Ex: 094980ee-XXX-XXX-XXX/Your Merchant ID</td></tr><tr><td colspan="1" rowspan="1">2</td><td colspan="1" rowspan="1">storeld</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1">Ex: 35b518f6-XXXX-XXXX /YourStore ID</td></tr><tr><td colspan="1" rowspan="1">3</td><td colspan="1" rowspan="1">CustomerOrderld</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">Unique string</td><td colspan="1" rowspan="1">Ex: Order123 // Every TimeUnique</td></tr><tr><td colspan="1" rowspan="1">4</td><td colspan="1" rowspan="1">merchantTransactonld</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">UniqueMinimum 10Digit string</td><td colspan="1" rowspan="1">Ex: 20240956354 // Unique IDassigned for everysingle transition.</td></tr><tr><td colspan="1" rowspan="1">5</td><td colspan="1" rowspan="1">TransactionTypeld</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">int</td><td colspan="1" rowspan="1">1 = Web2 = Android Devices3 = IOS Devices</td></tr><tr><td colspan="1" rowspan="1">6</td><td colspan="1" rowspan="1">totalAmount</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">Decimal</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">7</td><td colspan="1" rowspan="1">successUrl</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">8</td><td colspan="1" rowspan="1">failUrl</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1">_</td></tr><tr><td colspan="1" rowspan="1">9</td><td colspan="1" rowspan="1">cancelUrl</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">10</td><td colspan="1" rowspan="1">customerName</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1">_</td></tr><tr><td colspan="1" rowspan="1">11</td><td colspan="1" rowspan="1">customerEmail</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">12</td><td colspan="1" rowspan="1">customerAddress</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">13</td><td colspan="1" rowspan="1">customerAddress2</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">14</td><td colspan="1" rowspan="1">customerCity</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">15</td><td colspan="1" rowspan="1">customerState</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">16</td><td colspan="1" rowspan="1">customerPostcode</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">17</td><td colspan="1" rowspan="1">customerCountry</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">18</td><td colspan="1" rowspan="1">customerPhone</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">19</td><td colspan="1" rowspan="1">shipmentName</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">20</td><td colspan="1" rowspan="1">shipmentAddress</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">21</td><td colspan="1" rowspan="1">shipmentAddress2</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">22</td><td colspan="1" rowspan="1">shipmentCity</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">23</td><td colspan="1" rowspan="1">shipmentState</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">24</td><td colspan="1" rowspan="1">shipmentPostcode</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">25</td><td colspan="1" rowspan="1">shipmentCountry</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">26</td><td colspan="1" rowspan="1">valueA</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">27</td><td colspan="1" rowspan="1">valueB</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">28</td><td colspan="1" rowspan="1">valueC</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">29</td><td colspan="1" rowspan="1">valueD</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">30</td><td colspan="1" rowspan="1">shippingMethod</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">31</td><td colspan="1" rowspan="1">noOftem</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">32</td><td colspan="1" rowspan="1">productName</td><td colspan="1" rowspan="1">M</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">33</td><td colspan="1" rowspan="1">productProfile</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1"></td></tr><tr><td colspan="1" rowspan="1">34</td><td colspan="1" rowspan="1">productCategory</td><td colspan="1" rowspan="1">0</td><td colspan="1" rowspan="1">String</td><td colspan="1" rowspan="1">_</td></tr></table>

Parameter for Hash Creation:
<table><tr><td>Parameter Id</td><td>Parameter Name</td></tr><tr><td></td><td>merchantTransactonld</td></tr></table>

## API Endpoint:

https://sandboxpgapi.eps.com.bd/v1/EPSEngine/InitializeEPS

## Header:

<table><tr><td rowspan=1 colspan=1>Parameter Id</td><td rowspan=1 colspan=1>Parameter Name</td></tr><tr><td rowspan=1 colspan=1></td><td rowspan=1 colspan=1>x-hash</td></tr><tr><td rowspan=1 colspan=1>2</td><td rowspan=1 colspan=1>Authorization (Bearer token from 1stAPI)</td></tr></table>

Here x-hash is generated with transactionId and key that is provided

Authorization (Bearer token from 1st API

## Additional instruction:

1. merchantTransactonId should be unique for every transaction.

2. API consumers need to provide successUrl, failUrl, cancelUrl to get return data in query string of the url and have to process further using those data.

## Body:

"storeId": "your store id",   
“CustomerOrderId” : “orderNo12234” //unique every time   
"merchantTransactionId": "98726727464646746484646",//unique every time   
"transactionTypeId": 10,   
"financialEntityId": 0,   
"transitionStatusId": 0,   
"totalAmount": 1,   
"ipAddress": "103.12.45.69",   
"version": "1",   
"successUrl": "https://www.eps.com.bd/",   
"failUrl": "https://www.eps.com.bd/",   
"cancelUrl": "https://www.eps.com.bd/",   
"customerName": "Shariful Islam",   
"customerEmail": "example@gmail.com",   
"CustomerAddress": "Uttara, Dhaka-1230",   
"CustomerAddress2": "Uttara, Khulna-123011",   
"CustomerCity": "Khulna",   
"CustomerState": "Khulna",   
"CustomerPostcode": "12301",   
"CustomerCountry": "BD",   
"CustomerPhone": "01912610899",   
"ShipmentName": "ABC",   
"ShipmentAddress": "Address",   
"ShipmentAddress2": "Address",   
"ShipmentCity": "City Nam",   
"ShipmentState": "State Nam",   
"ShipmentPostcode": "1230",   
"ShipmentCountry": "BD",   
"ValueA": "",   
"ValueB": "",   
"ValueC": "",

```json
"ValueD": "",
"ShippingMethod": "NO",
"NoOfItem": "1",
"ProductName": "candy",
"ProductProfile": "general",
"ProductCategory": "Demo"
"ProductList":
[
{
"ProductName": "Product name 1",
"NoOfItem": "2",
"ProductProfile": "ProductProfile 1",
"ProductCategory": "Product Image URl",
"ProductPrice": "105"
},
{
"ProductName": "Product name 2",
"NoOfItem": "7",
"ProductProfile": "Product Image URl",
"ProductCategory": "ProductCategory 2",
"ProductPrice": "210"
}
]
```

## Response:

```json
"TransactionId": "23e02880-f378-4594-86f8-30ecb5998094",
"RedirectURL": "https://pg.eps.com.bd/PG?data=23e02880-f378-4594-86f8- 30ecb5998094",
"ErrorMessage": "",
"ErrorCode": null,
"FinancialEntityList": null
}
```

## API No. 03

Name: Verify Transaction

## HTTP Method: GET

<table><tr><td>Parameter Id</td><td>Parameter Name</td></tr><tr><td></td><td>merchantTransactionId</td></tr></table>

## API Endpoint:

https://sandboxpgapi.eps.com.bd/v1/EPSEngine/CheckMerchantTransactionStatus?merchantTransactionId=2   
02406241206158

Note: merchantTransactionId used in the Initialize API

## Header:

<table><tr><td rowspan=1 colspan=1>Parameter Id</td><td rowspan=1 colspan=1>Parameter Name</td></tr><tr><td rowspan=1 colspan=1></td><td rowspan=1 colspan=1>x-hash</td></tr><tr><td rowspan=1 colspan=1>2</td><td rowspan=1 colspan=1>Authorization (Bearer token from 1stAPI)</td></tr></table>

X-hash generated using HashKey And merchantTransactionId

## Body:

## Response:

```csv
"MerchantTransactionId": "20240624120615835",
"Status": "Success",
"TotalAmount": "1.00",
"TransactionDate": "24 Jun 2024 06:06:19 PM",
"TransactionType": "Purchase",
"FinancialEntity": "OKWallet",
"ErrorCode": “”,
"ErrorMessage": “”,
"CustomerId": “3245”,
"CustomerName": "Shariful Islam",
"CustomerEmail": "example@gmail.com",
"CustomerAddress": "Uttara, Dhaka-1230",
"CustomerAddress2": "Uttara, Khulna-123011",
"CustomerCity": "Khulna",
"CustomerState": "Khulna",
"CustomerPostcode": "12301",
"CustomerCountry": "BD",
"CustomerPhone": "01912610899",
"ShipmentName": "ABC",
"ShipmentAddress": "Address",
"ShipmentAddress2": "Address",
"ShipmentCity": "City Nam",
"ShipmentState": "State Nam",
"ShipmentPostcode": "1230",
"ShipmentCountry": "BD",
"ValueA": "",
"ValueB": "",
"ValueC": "",
"ValueD": "",
"ShippingMethod": "NO",
"NoOfItem": "1",
"ProductName": "candy",
"ProductProfile": "general",
"ProductCategory": "Demo"
```