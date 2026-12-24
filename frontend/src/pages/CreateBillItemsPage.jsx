import { Navigate, useParams } from 'react-router-dom'

function CreateBillItemsPage() {
  const { billId } = useParams()
  return <Navigate replace to={`/bills/${billId}/edit?addItem=1`} />
}

export default CreateBillItemsPage
